import { withTransaction } from '../db.js';

/**
 * Applies a final payment outcome. Idempotent: only a payment still in 'pending'
 * is updated, so duplicate webhooks / polls cannot double-apply.
 *
 * `requestId` is our own request_id. It finds the payment when the push timed out
 * before Tranzit's id could be saved.
 */
export async function applyPaymentResult(checkoutRequestId, { requestId, success, receipt, amount, resultCode, resultDesc, raw }) {
  return withTransaction(async (conn) => {
    let [[found]] = await conn.execute('SELECT id FROM payments WHERE checkout_request_id = ?', [checkoutRequestId]);
    if (!found && requestId) {
      [[found]] = await conn.execute('SELECT id FROM payments WHERE merchant_request_id = ?', [requestId]);
    }
    if (!found) return { applied: false, reason: 'unknown_checkout_request' };
    const [[payment]] = await conn.execute('SELECT * FROM payments WHERE id = ? FOR UPDATE', [found.id]);
    if (!payment.checkout_request_id) {
      await conn.execute('UPDATE payments SET checkout_request_id = ? WHERE id = ?', [checkoutRequestId, payment.id]);
    }
    // Tranzit can report a payment as paid first and send its M-Pesa receipt a moment later.
    if (payment.status === 'paid' && success && receipt && !payment.mpesa_receipt) {
      await conn.execute('UPDATE payments SET mpesa_receipt = ? WHERE id = ?', [receipt, payment.id]);
      return { applied: true, status: 'paid', orderId: payment.order_id };
    }
    // A verified success may still upgrade a 'failed' payment (e.g. timed out locally but the
    // customer did pay) so that money received is never lost from the records.
    const upgradable = payment.status === 'pending' || (payment.status === 'failed' && success);
    if (!upgradable) return { applied: false, reason: 'already_final', status: payment.status };

    const [[order]] = await conn.execute('SELECT * FROM orders WHERE id = ? FOR UPDATE', [payment.order_id]);

    let finalSuccess = success;
    let desc = resultDesc;
    if (success && amount != null && Number(amount) < Number(payment.amount)) {
      finalSuccess = false;
      desc = `Amount mismatch: expected ${payment.amount}, received ${amount}`;
    }
    if (success && order.status === 'cancelled') {
      // Paid after the order was cancelled/expired: record the money, flag for manual refund.
      desc = `${desc || 'Paid'} (order was already cancelled – refund required)`;
    }

    await conn.execute(
      `UPDATE payments SET status = ?, mpesa_receipt = COALESCE(?, mpesa_receipt), result_code = ?, result_desc = ?,
         raw_callback = COALESCE(?, raw_callback) WHERE id = ?`,
      [
        finalSuccess ? 'paid' : 'failed',
        finalSuccess ? receipt : null,
        resultCode ?? null,
        (desc || '').slice(0, 255),
        raw ? JSON.stringify(raw) : null,
        payment.id,
      ]
    );

    if (finalSuccess) {
      await conn.execute('UPDATE orders SET payment_status = ? WHERE id = ?', ['paid', order.id]);
      if (order.status === 'pending') {
        await conn.execute('UPDATE orders SET status = ? WHERE id = ?', ['confirmed', order.id]);
        await conn.execute('INSERT INTO order_status_history (order_id, status, note) VALUES (?, ?, ?)', [
          order.id,
          'confirmed',
          `M-Pesa payment received${receipt ? ` (${receipt})` : ''}`,
        ]);
      }
    } else if (order.payment_status !== 'paid') {
      await conn.execute('UPDATE orders SET payment_status = ? WHERE id = ?', ['failed', order.id]);
    }
    return { applied: true, status: finalSuccess ? 'paid' : 'failed', orderId: order.id };
  });
}
