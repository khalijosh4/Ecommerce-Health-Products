import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import { z } from 'zod';
import { config, mpesaConfigured } from '../config.js';
import { query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { badRequest, HttpError, notFound } from '../middleware/errors.js';
import { kenyanPhone } from '../utils/helpers.js';
import { applyPaymentResult, parseCallback, stkPush, stkQuery, verifyCallbackToken } from '../services/mpesa.js';

const router = Router();

const stkLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many payment attempts. Please wait a few minutes.' },
});

router.get('/payments/mpesa/config', (req, res) => {
  res.json({ available: mpesaConfigured() || config.mpesa.simulate, simulated: !mpesaConfigured() && config.mpesa.simulate, env: config.mpesa.env });
});

const stkSchema = z.object({
  orderNumber: z.string().trim().max(24),
  phone: kenyanPhone,
});

router.post('/payments/mpesa/stk', requireAuth, stkLimiter, async (req, res) => {
  const d = stkSchema.parse(req.body);
  const [order] = await query('SELECT * FROM orders WHERE order_number = ? AND user_id = ?', [d.orderNumber, req.user.id]);
  if (!order) throw notFound('Order not found.');
  if (order.payment_method !== 'mpesa') throw badRequest('This order is set to cash on delivery.');
  if (order.status === 'cancelled') throw badRequest('This order has been cancelled.');
  if (order.payment_status === 'paid') throw badRequest('This order has already been paid.');

  // Re-use a very recent pending request instead of spamming the customer's phone.
  const [recent] = await query(
    `SELECT * FROM payments WHERE order_id = ? AND method = 'mpesa' AND status = 'pending'
       AND created_at > (UTC_TIMESTAMP() - INTERVAL 60 SECOND) ORDER BY id DESC LIMIT 1`,
    [order.id]
  );
  if (recent) {
    return res.json({ checkoutRequestId: recent.checkout_request_id, status: 'pending', message: 'Check your phone to complete payment.' });
  }

  // M-Pesa only accepts whole shillings; round up so the order is never under-paid.
  const amount = Math.ceil(Number(order.total));
  let result;
  let simulated = false;
  if (mpesaConfigured()) {
    try {
      result = await stkPush({ phone: d.phone, amount, accountReference: order.order_number.replace(/-/g, '').slice(-12), description: 'Order payment' });
    } catch (err) {
      console.error('STK push failed:', err.message, err.daraja ?? '');
      throw new HttpError(502, 'We could not reach M-Pesa right now. Please try again or choose cash on delivery.');
    }
  } else if (config.mpesa.simulate) {
    simulated = true;
    result = {
      merchantRequestId: `SIM-${crypto.randomUUID()}`,
      checkoutRequestId: `ws_SIM_${crypto.randomBytes(10).toString('hex')}`,
      customerMessage: 'Simulated STK push (development mode).',
    };
  } else {
    throw new HttpError(503, 'M-Pesa payments are not available yet. Please choose cash on delivery.');
  }

  await query(
    `INSERT INTO payments (order_id, method, status, amount, phone, merchant_request_id, checkout_request_id)
     VALUES (?, 'mpesa', 'pending', ?, ?, ?, ?)`,
    [order.id, amount, d.phone, result.merchantRequestId, result.checkoutRequestId]
  );
  await query("UPDATE orders SET payment_status = 'pending' WHERE id = ? AND payment_status <> 'paid'", [order.id]);

  res.json({
    checkoutRequestId: result.checkoutRequestId,
    status: 'pending',
    simulated,
    message: simulated ? result.customerMessage : 'We have sent a payment request to your phone. Enter your M-Pesa PIN to complete.',
  });
});

async function ownPayment(checkoutRequestId, userId) {
  const id = z.string().max(100).parse(checkoutRequestId);
  const [p] = await query(
    `SELECT p.*, o.order_number FROM payments p JOIN orders o ON o.id = p.order_id
     WHERE p.checkout_request_id = ? AND o.user_id = ?`,
    [id, userId]
  );
  if (!p) throw notFound('Payment not found.');
  return p;
}

router.get('/payments/mpesa/status/:checkoutRequestId', requireAuth, async (req, res) => {
  let p = await ownPayment(req.params.checkoutRequestId, req.user.id);
  const ageSeconds = (Date.now() - new Date(p.created_at).getTime()) / 1000;

  // If the callback hasn't arrived (e.g. no public URL yet), ask Daraja directly.
  if (p.status === 'pending' && mpesaConfigured() && !p.checkout_request_id.startsWith('ws_SIM_') && ageSeconds > 15) {
    try {
      const q = await stkQuery(p.checkout_request_id);
      if (q.state !== 'pending') {
        await applyPaymentResult(p.checkout_request_id, {
          success: q.state === 'paid',
          receipt: null,
          amount: null,
          resultCode: q.resultCode,
          resultDesc: q.resultDesc,
        });
        p = await ownPayment(req.params.checkoutRequestId, req.user.id);
      }
    } catch (err) {
      console.error('STK query failed:', err.message);
    }
  }
  // Simulated payments can't be queried, so give up on them after 3 minutes.
  // Real ones are only ever resolved by Daraja (callback or STK query).
  if (p.status === 'pending' && ageSeconds > 180 && p.checkout_request_id.startsWith('ws_SIM_')) {
    await applyPaymentResult(p.checkout_request_id, { success: false, resultCode: 'TIMEOUT', resultDesc: 'Payment request timed out.' });
    p = await ownPayment(req.params.checkoutRequestId, req.user.id);
  }
  res.json({ status: p.status, receipt: p.mpesa_receipt, description: p.result_desc, orderNumber: p.order_number });
});

/**
 * Daraja callback. Daraja does not sign callbacks, so this endpoint:
 *  1. requires a secret token in the URL (MPESA_CALLBACK_TOKEN),
 *  2. only touches a payment whose CheckoutRequestID we created,
 *  3. verifies the amount paid is not less than expected,
 *  4. confirms "success" callbacks with an STK Query to Daraja before marking paid,
 *  5. is idempotent (only pending payments change).
 * It always answers 200 with Daraja's expected shape so Daraja does not retry forever.
 */
router.post('/payments/mpesa/callback/:token', async (req, res) => {
  const ack = { ResultCode: 0, ResultDesc: 'Accepted' };
  if (!verifyCallbackToken(req.params.token)) {
    console.warn('Rejected M-Pesa callback with invalid token from', req.ip);
    return res.status(403).json({ ResultCode: 1, ResultDesc: 'Rejected' });
  }
  const cb = parseCallback(req.body);
  if (!cb) return res.json(ack);

  try {
    let success = cb.resultCode === '0';
    let desc = cb.resultDesc;
    if (success) {
      const q = await stkQuery(cb.checkoutRequestId).catch(() => ({ state: 'pending' }));
      if (q.state === 'pending') {
        // Could not confirm yet: leave pending; the status poll will re-check with Daraja.
        console.warn('Callback success not yet confirmable via STK query:', cb.checkoutRequestId);
        await query('UPDATE payments SET raw_callback = ? WHERE checkout_request_id = ? AND status = ?', [
          JSON.stringify(req.body),
          cb.checkoutRequestId,
          'pending',
        ]);
        return res.json(ack);
      }
      if (q.state !== 'paid') {
        success = false;
        desc = `Callback reported success but Daraja query says: ${q.resultDesc}`;
      }
    }
    const r = await applyPaymentResult(cb.checkoutRequestId, {
      success,
      receipt: cb.receipt,
      amount: cb.amount,
      resultCode: cb.resultCode,
      resultDesc: desc,
      raw: req.body,
    });
    if (!r.applied) console.info('M-Pesa callback not applied:', cb.checkoutRequestId, r.reason);
  } catch (err) {
    console.error('Error processing M-Pesa callback:', err);
  }
  res.json(ack);
});

/** Development only: complete a simulated STK push. */
router.post('/payments/mpesa/simulate/:checkoutRequestId', requireAuth, async (req, res) => {
  if (!config.mpesa.simulate) throw notFound('Route not found.');
  const p = await ownPayment(req.params.checkoutRequestId, req.user.id);
  if (!p.checkout_request_id.startsWith('ws_SIM_')) throw badRequest('Not a simulated payment.');
  const { outcome } = z.object({ outcome: z.enum(['success', 'fail']) }).parse(req.body);
  await applyPaymentResult(p.checkout_request_id, {
    success: outcome === 'success',
    receipt: outcome === 'success' ? `SIM${crypto.randomBytes(4).toString('hex').toUpperCase()}` : null,
    amount: Number(p.amount),
    resultCode: outcome === 'success' ? '0' : '1032',
    resultDesc: outcome === 'success' ? 'Simulated payment successful' : 'Request cancelled by user (simulated)',
  });
  const after = await ownPayment(req.params.checkoutRequestId, req.user.id);
  res.json({ status: after.status, receipt: after.mpesa_receipt });
});

export default router;
