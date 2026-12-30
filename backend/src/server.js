import { config, tranzitConfigured, tranzitTestMode } from './config.js';
import { createApp } from './app.js';
import { pool, withTransaction } from './db.js';
import { firstAdminSetup } from './routes/setup.js';
import { prepareImageStore } from './services/imageStore.js';
import { restockOrder } from './services/orders.js';

const UNPAID_EXPIRY_MINUTES = Number(process.env.UNPAID_ORDER_EXPIRY_MINUTES || 60);

/**
 * M-Pesa orders reserve stock at checkout. If they are never paid, cancel them
 * after UNPAID_ORDER_EXPIRY_MINUTES and return the stock.
 */
async function expireUnpaidOrders() {
  try {
    const [rows] = await pool.execute(
      `SELECT id FROM orders WHERE payment_method = 'mpesa' AND status = 'pending'
         AND payment_status IN ('unpaid', 'pending', 'failed') AND created_at < (UTC_TIMESTAMP() - INTERVAL ? MINUTE)`,
      [UNPAID_EXPIRY_MINUTES]
    );
    for (const { id } of rows) {
      await withTransaction(async (conn) => {
        const [[o]] = await conn.execute('SELECT status, payment_status FROM orders WHERE id = ? FOR UPDATE', [id]);
        if (o.status !== 'pending' || o.payment_status === 'paid') return;
        await conn.execute("UPDATE orders SET status = 'cancelled', payment_status = 'failed' WHERE id = ?", [id]);
        // 'failed' (not 'cancelled') so a late, verified M-Pesa success can still be recorded.
        await conn.execute(
          "UPDATE payments SET status = 'failed', result_desc = 'Expired – no confirmation received' WHERE order_id = ? AND status = 'pending'",
          [id]
        );
        await conn.execute('INSERT INTO order_status_history (order_id, status, note) VALUES (?, ?, ?)', [
          id,
          'cancelled',
          'Automatically cancelled – M-Pesa payment not received in time',
        ]);
        await restockOrder(conn, id);
      });
    }
    if (rows.length) console.log(`Expired ${rows.length} unpaid M-Pesa order(s).`);
  } catch (err) {
    console.error('Unpaid order expiry job failed:', err.message);
  }
}

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`API listening on http://localhost:${config.port} (${config.nodeEnv})`);
  if (tranzitConfigured()) {
    console.log(`M-Pesa: Tranzit, ${tranzitTestMode() ? 'TEST' : 'live'} token`);
    if (tranzitTestMode() && config.isProduction)
      console.warn('WARNING: test Tranzit token in production – orders are marked paid without any money moving.');
    if (!config.tranzit.webhookSecret)
      console.warn('TRANZIT_WEBHOOK_SECRET is not set – webhooks are rejected; results only arrive while the customer keeps the page open.');
  } else if (config.tranzit.apiToken) console.warn('M-Pesa: TRANZIT_API_TOKEN is set but the receiver is incomplete – set TRANZIT_RECEIVER_ID, or TRANZIT_RECEIVER_TYPE and its details');
  else if (config.mpesa.simulate) console.log('M-Pesa: NOT configured – SIMULATION mode (development only)');
  else console.log('M-Pesa: NOT configured – customers can only use cash on delivery');
});

prepareImageStore().catch((err) => console.error('Image storage check failed:', err.message));

firstAdminSetup
  .issueCode()
  .then((code) => {
    if (!code) return;
    console.log('This store has no admin yet. Create the first one:');
    console.log(`  Page:       ${config.isProduction ? config.corsOrigins[0] : 'http://localhost:6060'}/setup`);
    console.log(`  Setup code: ${code}  (works once; keep it private)`);
  })
  .catch((err) => console.error('Could not check for a first admin:', err.message));

const timer = setInterval(expireUnpaidOrders, 5 * 60 * 1000);
timer.unref();

function shutdown() {
  clearInterval(timer);
  server.close(() => pool.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
