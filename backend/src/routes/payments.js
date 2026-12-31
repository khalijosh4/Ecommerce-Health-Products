import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import { z } from 'zod';
import { config, tranzitConfigured, tranzitTestMode } from '../config.js';
import { query } from '../db.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { badRequest, HttpError, notFound } from '../middleware/errors.js';
import { kenyanPhone } from '../utils/helpers.js';
import { applyPaymentResult } from '../services/payments.js';
import * as tranzit from '../services/tranzit.js';

const router = Router();

const stkLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many payment attempts. Please wait a few minutes.' },
});

const MAX_STK_AMOUNT = 250_000; // M-Pesa limit for one payment
const SIM_PREFIX = 'ws_SIM_';

const PUSH_ERRORS = {
  prompt_open: [409, 'There is already an M-Pesa prompt on this phone. Complete or wait for it, then try again.'],
  too_many_requests: [429, 'Too many payment attempts. Please wait a few minutes.'],
  mpesa_refused: [502, 'M-Pesa refused this request. Check the phone number and try again, or choose cash on delivery.'],
};
const PUSH_ERROR_DEFAULT = [502, 'We could not start the M-Pesa payment right now. Please try again or choose cash on delivery.'];

router.get('/payments/mpesa/config', (req, res) => {
  res.json({
    available: tranzitConfigured() || config.mpesa.simulate,
    simulated: !tranzitConfigured() && config.mpesa.simulate,
    env: tranzitConfigured() && !tranzitTestMode() ? 'live' : 'test',
  });
});

const stkSchema = z.object({
  orderNumber: z.string().trim().max(24),
  phone: kenyanPhone,
  guestToken: z.string().trim().max(128).optional(),
});

async function findOrderForPayment(orderNumber, req, guestToken) {
  const [order] = await query('SELECT * FROM orders WHERE order_number = ?', [orderNumber]);
  if (!order) throw notFound('Order not found.');
  if (req.user?.id && order.user_id === req.user.id) return order;
  if (guestToken && order.guest_token && guestToken.length === order.guest_token.length && crypto.timingSafeEqual(Buffer.from(order.guest_token), Buffer.from(guestToken))) return order;
  if (order.user_id && !req.user?.id) throw notFound('Order not found.');
  throw notFound('Order not found.');
}

router.post('/payments/mpesa/stk', optionalAuth, stkLimiter, async (req, res) => {
  const d = stkSchema.parse(req.body);
  const order = await findOrderForPayment(d.orderNumber, req, d.guestToken);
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
    return res.json({ checkoutRequestId: recent.checkout_request_id ?? recent.merchant_request_id, status: 'pending', message: 'Check your phone to complete payment.' });
  }

  // M-Pesa only accepts whole shillings; round up so the order is never under-paid.
  const amount = Math.ceil(Number(order.total));

  if (amount > MAX_STK_AMOUNT) {
    throw badRequest('This order is above the M-Pesa limit of KES 250,000 per payment. Please contact us to arrange payment.');
  }

  const simulated = !tranzitConfigured() && config.mpesa.simulate;
  if (!tranzitConfigured() && !simulated) {
    throw new HttpError(503, 'M-Pesa payments are not available yet. Please choose cash on delivery.');
  }

  // Save the attempt before prompting, so a webhook can always be matched to it.
  const requestId = simulated ? `SIM-${crypto.randomUUID()}` : `ord-${order.id}-${crypto.randomUUID()}`;
  let checkoutRequestId = simulated ? `${SIM_PREFIX}${crypto.randomBytes(10).toString('hex')}` : null;
  const payment = await query(
    `INSERT INTO payments (order_id, method, status, amount, phone, merchant_request_id, checkout_request_id)
     VALUES (?, 'mpesa', 'pending', ?, ?, ?, ?)`,
    [order.id, amount, d.phone, requestId, checkoutRequestId]
  );

  if (!simulated) {
    try {
      const result = await tranzit.stkPush({
        phone: d.phone,
        amount,
        reference: order.order_number,
        requestId,
        description: `Order ${order.order_number}`,
        accountReference: order.order_number.replace(/-/g, '').slice(-12),
      });
      checkoutRequestId = result.id;
      await query('UPDATE payments SET checkout_request_id = ? WHERE id = ?', [result.id, payment.insertId]);
    } catch (err) {
      console.error('Tranzit STK push failed:', err.code ?? '', err.message, err.fields ?? '');
      if (!err.unconfirmed) {
        await query("UPDATE payments SET status = 'failed', result_desc = ? WHERE id = ? AND status = 'pending'", [
          `Prompt not sent: ${err.message}`.slice(0, 255),
          payment.insertId,
        ]);
        throw new HttpError(...(PUSH_ERRORS[err.code] ?? PUSH_ERROR_DEFAULT));
      }
      // The prompt may have been sent: keep the payment pending and wait for the webhook.
    }
  }
  await query("UPDATE orders SET payment_status = 'pending' WHERE id = ? AND payment_status <> 'paid'", [order.id]);

  res.json({
    checkoutRequestId: checkoutRequestId ?? requestId,
    status: 'pending',
    simulated,
    message: simulated
      ? 'Simulated STK push (development mode).'
      : checkoutRequestId
        ? 'We have sent a payment request to your phone. Enter your M-Pesa PIN to complete.'
        : 'M-Pesa is slow to respond. If a prompt appears on your phone, enter your PIN to complete.',
  });
});

/** `id` is Tranzit's payment id, or our own request_id if Tranzit's was not known yet. */
async function ownPayment(checkoutRequestId, req, guestToken) {
  const id = z.string().max(100).parse(checkoutRequestId);
  const [p] = await query(
    `SELECT p.*, o.order_number, o.user_id, o.guest_token FROM payments p JOIN orders o ON o.id = p.order_id
     WHERE (p.checkout_request_id = ? OR p.merchant_request_id = ?)`,
    [id, id]
  );
  if (!p) throw notFound('Payment not found.');
  const isOwner = req.user?.id && p.user_id === req.user.id;
  const isGuest = guestToken && p.guest_token && guestToken.length === p.guest_token.length && crypto.timingSafeEqual(Buffer.from(p.guest_token), Buffer.from(guestToken));
  if (!isOwner && !isGuest) throw notFound('Payment not found.');
  return p;
}

router.get('/payments/mpesa/status/:checkoutRequestId', optionalAuth, async (req, res) => {
  const guestToken = typeof req.query.guestToken === 'string' ? req.query.guestToken : '';
  let p = await ownPayment(req.params.checkoutRequestId, req, guestToken);
  const ageSeconds = (Date.now() - new Date(p.created_at).getTime()) / 1000;

  const isSimulated = String(p.checkout_request_id).startsWith(SIM_PREFIX);

  // Ask Tranzit if its webhook hasn't arrived yet.
  if (p.status === 'pending' && ageSeconds > 10 && p.checkout_request_id && !isSimulated && tranzitConfigured()) {
    try {
      const q = await tranzit.getPayment(p.checkout_request_id);
      if (q.status === 'paid' || q.status === 'failed') {
        await applyPaymentResult(p.checkout_request_id, {
          success: q.status === 'paid',
          receipt: q.receipt,
          amount: q.amount,
          resultCode: q.resultCode,
          resultDesc: q.resultDesc || q.status,
          raw: q.raw,
        });
        p = await ownPayment(req.params.checkoutRequestId, req, guestToken);
      }
    } catch (err) {
      console.error('Tranzit payment status check failed:', err.message);
    }
  }

  // Simulated payments can't be queried, so give up on them after 3 minutes.
  // Real ones are only ever resolved by Tranzit (webhook or status check).
  if (p.status === 'pending' && ageSeconds > 180 && isSimulated) {
    await applyPaymentResult(p.checkout_request_id, { success: false, resultCode: 'TIMEOUT', resultDesc: 'Payment request timed out.' });
    p = await ownPayment(req.params.checkoutRequestId, req, guestToken);
  }
  res.json({ status: p.status, receipt: p.mpesa_receipt, description: p.result_desc, orderNumber: p.order_number });
});

/**
 * Tranzit webhook (give this public https address to Tranzit):
 *   POST /api/webhooks/tranzit  -> https://mzimawellness.co.ke/api/webhooks/tranzit
 *
 * Tranzit signs webhooks with X-Tranzit-Signature (HMAC-SHA256 over "<time>.<id>.<rawBody>").
 * We verify the signature, then apply the result idempotently.
 * Anything but a 2xx makes Tranzit send it again later, so only answer 500 when saving failed.
 */
router.post('/webhooks/tranzit', async (req, res) => {
  if (!tranzit.verifyWebhookSignature(req)) {
    console.warn('Rejected Tranzit webhook with invalid signature from', req.ip);
    return res.status(401).json({ ok: false });
  }

  // Acknowledge test pings.
  if (req.body?.event === 'ping') {
    return res.status(200).json({ ok: true });
  }

  const cb = tranzit.parseWebhook(req.body);
  if (!cb) return res.status(200).json({ ok: true });

  // Only act on final states.
  if (cb.status !== 'paid' && cb.status !== 'failed') {
    return res.status(200).json({ ok: true });
  }

  try {
    const r = await applyPaymentResult(cb.id, {
      requestId: cb.requestId,
      success: cb.status === 'paid',
      receipt: cb.receipt,
      amount: cb.amount,
      resultCode: cb.resultCode,
      resultDesc: cb.resultDesc || cb.status,
      raw: req.body,
    });
    if (!r.applied) console.info('Tranzit webhook not applied:', cb.id, r.reason);
  } catch (err) {
    console.error('Error processing Tranzit webhook:', err);
    return res.status(500).json({ ok: false });
  }

  return res.status(200).json({ ok: true });
});

/** Development only: complete a simulated STK push. */
router.post('/payments/mpesa/simulate/:checkoutRequestId', optionalAuth, async (req, res) => {
  if (!config.mpesa.simulate) throw notFound('Route not found.');
  const guestToken = typeof req.body?.guestToken === 'string' ? req.body.guestToken : (typeof req.query.guestToken === 'string' ? req.query.guestToken : '');
  const p = await ownPayment(req.params.checkoutRequestId, req, guestToken);
  if (!p.checkout_request_id?.startsWith(SIM_PREFIX)) throw badRequest('Not a simulated payment.');
  const { outcome } = z.object({ outcome: z.enum(['success', 'fail']) }).parse(req.body);
  await applyPaymentResult(p.checkout_request_id, {
    success: outcome === 'success',
    receipt: outcome === 'success' ? `SIM${crypto.randomBytes(4).toString('hex').toUpperCase()}` : null,
    amount: Number(p.amount),
    resultCode: outcome === 'success' ? '0' : '1032',
    resultDesc: outcome === 'success' ? 'Simulated payment successful' : 'Request cancelled by user (simulated)',
  });
  const after = await ownPayment(req.params.checkoutRequestId, req, guestToken);
  res.json({ status: after.status, receipt: after.mpesa_receipt });
});

export default router;
