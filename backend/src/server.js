import { config, mpesaConfigured } from './config.js';
import { createApp } from './app.js';
import { pool, withTransaction } from './db.js';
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
  if (mpesaConfigured()) console.log(`M-Pesa: ${config.mpesa.env} mode`);
  else if (config.mpesa.simulate) console.log('M-Pesa: NOT configured – SIMULATION mode (development only)');
  else console.log('M-Pesa: NOT configured – customers can only use cash on delivery');
});

const timer = setInterval(expireUnpaidOrders, 5 * 60 * 1000);
timer.unref();

function shutdown() {
  clearInterval(timer);
  server.close(() => pool.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
