import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import { z } from 'zod';
import { config, mpesaConfigured, tranzitConfigured } from '../config.js';
import { query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { badRequest, HttpError, notFound } from '../middleware/errors.js';
import { kenyanPhone } from '../utils/helpers.js';
import { applyPaymentResult, parseCallback, stkPush, stkQuery, verifyCallbackToken } from '../services/mpesa.js';
import * as tranzit from '../services/tranzit.js';

const router = Router();

const stkLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many payment attempts. Please wait a few minutes.' },
});

function useTranzit() {
  return config.mpesaGateway === 'tranzit' && tranzitConfigured();
}

router.get('/payments/mpesa/config', (req, res) => {
  res.json({
    available: mpesaConfigured() || config.mpesa.simulate,
    simulated: !mpesaConfigured() && config.mpesa.simulate,
    env: useTranzit() ? 'live' : config.mpesa.env,
    gateway: useTranzit() ? 'tranzit' : 'daraja',
  });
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

  // --- Tranzit gateway ---
  if (useTranzit()) {
    let result;
    try {
      result = await tranzit.stkPush({
        phone: d.phone,
        amount,
        reference: order.order_number,
        requestId: `ord-${order.id}-${Date.now()}`,
        description: `Order ${order.order_number}`,
        accountReference: config.tranzit.accountReference || order.order_number.replace(/-/g, '').slice(-12),
      });
    } catch (err) {
      console.error('Tranzit STK push failed:', err.message, err.tranzit ?? err.code ?? '');
      if (err.code === 'pending_acceptance') {
        throw new HttpError(202, 'Payment request is being processed. Please wait a moment and check the status.');
      }
      const msg =
        err.code === 'receiver_pending'
          ? 'The payment receiver is pending approval. Please contact support.'
          : err.code === 'receiver_blocked'
            ? 'The payment receiver is not available. Please contact support.'
            : err.code === 'prompt_open'
              ? 'There is already an M-Pesa prompt on this phone. Complete or wait for it, then try again.'
              : 'We could not reach M-Pesa right now. Please try again or choose cash on delivery.';
      throw new HttpError(502, msg);
    }

    await query(
      `INSERT INTO payments (order_id, method, status, amount, phone, merchant_request_id, checkout_request_id)
       VALUES (?, 'mpesa', 'pending', ?, ?, ?, ?)`,
      [order.id, amount, d.phone, result.repeated ? 'tranzit-repeat' : 'tranzit', result.id]
    );
    await query("UPDATE orders SET payment_status = 'pending' WHERE id = ? AND payment_status <> 'paid'", [order.id]);

    return res.json({
      checkoutRequestId: result.id,
      status: 'pending',
      simulated: false,
      message: 'We have sent a payment request to your phone. Enter your M-Pesa PIN to complete.',
    });
  }

  // --- Daraja (legacy) / simulated ---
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

  // Poll gateway if callback hasn't arrived yet.
  if (p.status === 'pending' && ageSeconds > 10) {
    const isSimulated = String(p.checkout_request_id).startsWith('ws_SIM_');
    const isTranzit = String(p.checkout_request_id).startsWith('STK-') || useTranzit();

    if (!isSimulated && isTranzit && tranzitConfigured()) {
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
          p = await ownPayment(req.params.checkoutRequestId, req.user.id);
        }
      } catch (err) {
        console.error('Tranzit payment status check failed:', err.message);
      }
    } else if (!isSimulated && mpesaConfigured() && !useTranzit()) {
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
  }

  // Simulated payments can't be queried, so give up on them after 3 minutes.
  // Real ones are only ever resolved by gateway (callback or status query).
  if (p.status === 'pending' && ageSeconds > 180 && String(p.checkout_request_id).startsWith('ws_SIM_')) {
    await applyPaymentResult(p.checkout_request_id, { success: false, resultCode: 'TIMEOUT', resultDesc: 'Payment request timed out.' });
    p = await ownPayment(req.params.checkoutRequestId, req.user.id);
  }
  res.json({ status: p.status, receipt: p.mpesa_receipt, description: p.result_desc, orderNumber: p.order_number });
});

/**
 * Tranzit webhook (exact URL configured in Tranzit dashboard):
 *   POST /api/webhooks/tranzit  -> https://mzimawellness.co.ke/api/webhooks/tranzit
 *
 * Tranzit signs webhooks with X-Tranzit-Signature (HMAC-SHA256 over "<time>.<id>.<rawBody>").
 * We verify the signature, then apply the result idempotently.
 * Always return 2xx quickly so Tranzit does not retry unnecessarily.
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
  }

  return res.status(200).json({ ok: true });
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
