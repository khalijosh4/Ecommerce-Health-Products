// Safaricom Daraja (M-Pesa Express / STK Push) integration.
// Docs: https://developer.safaricom.co.ke/APIs/MpesaExpressSimulate
import crypto from 'node:crypto';
import { config, mpesaConfigured } from '../config.js';
import { withTransaction } from '../db.js';

const BASE_URLS = {
  sandbox: 'https://sandbox.safaricom.co.ke',
  production: 'https://api.safaricom.co.ke',
};

function baseUrl() {
  return BASE_URLS[config.mpesa.env] || BASE_URLS.sandbox;
}

/** Daraja expects timestamps in Kenya time (EAT, UTC+3) formatted YYYYMMDDHHmmss. */
export function darajaTimestamp(date = new Date()) {
  const eat = new Date(date.getTime() + 3 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return (
    eat.getUTCFullYear() +
    p(eat.getUTCMonth() + 1) +
    p(eat.getUTCDate()) +
    p(eat.getUTCHours()) +
    p(eat.getUTCMinutes()) +
    p(eat.getUTCSeconds())
  );
}

function stkPassword(timestamp) {
  const { shortcode, passkey } = config.mpesa;
  return Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');
}

let cachedToken = null; // { token, expiresAt }

async function getAccessToken() {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token;
  const { consumerKey, consumerSecret } = config.mpesa;
  const auth = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');
  const res = await fetch(`${baseUrl()}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${auth}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Daraja auth failed (HTTP ${res.status})`);
  const body = await res.json();
  cachedToken = { token: body.access_token, expiresAt: Date.now() + Number(body.expires_in || 3599) * 1000 };
  return cachedToken.token;
}

async function darajaPost(path, payload) {
  const token = await getAccessToken();
  const res = await fetch(`${baseUrl()}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

export function callbackUrl() {
  return `${config.mpesa.callbackBaseUrl}/api/payments/mpesa/callback/${encodeURIComponent(config.mpesa.callbackToken)}`;
}

/** Sends an STK push prompt to the customer's phone. Amount must be a whole number of KES. */
export async function stkPush({ phone, amount, accountReference, description }) {
  if (!mpesaConfigured()) throw new Error('M-Pesa is not configured.');
  const timestamp = darajaTimestamp();
  const { shortcode, transactionType } = config.mpesa;
  const { ok, body } = await darajaPost('/mpesa/stkpush/v1/processrequest', {
    BusinessShortCode: shortcode,
    Password: stkPassword(timestamp),
    Timestamp: timestamp,
    TransactionType: transactionType,
    Amount: amount,
    PartyA: phone,
    PartyB: shortcode,
    PhoneNumber: phone,
    CallBackURL: callbackUrl(),
    AccountReference: accountReference.slice(0, 12),
    TransactionDesc: description.slice(0, 13),
  });
  if (!ok || body.ResponseCode !== '0') {
    const msg = body.errorMessage || body.ResponseDescription || 'M-Pesa request was not accepted.';
    const err = new Error(msg);
    err.daraja = body;
    throw err;
  }
  return {
    merchantRequestId: body.MerchantRequestID,
    checkoutRequestId: body.CheckoutRequestID,
    customerMessage: body.CustomerMessage,
  };
}

/**
 * Asks Daraja for the authoritative result of an STK push.
 * Returns { state: 'paid' | 'failed' | 'pending', resultCode, resultDesc }.
 */
export async function stkQuery(checkoutRequestId) {
  const timestamp = darajaTimestamp();
  const { ok, body } = await darajaPost('/mpesa/stkpushquery/v1/query', {
    BusinessShortCode: config.mpesa.shortcode,
    Password: stkPassword(timestamp),
    Timestamp: timestamp,
    CheckoutRequestID: checkoutRequestId,
  });
  if (!ok) {
    // "The transaction is being processed" comes back as an error until the customer acts.
    return { state: 'pending', resultCode: body.errorCode ?? null, resultDesc: body.errorMessage ?? 'Pending' };
  }
  const code = String(body.ResultCode);
  return { state: code === '0' ? 'paid' : 'failed', resultCode: code, resultDesc: body.ResultDesc };
}

export function verifyCallbackToken(token) {
  const expected = Buffer.from(config.mpesa.callbackToken || '');
  const given = Buffer.from(String(token || ''));
  return expected.length > 0 && expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

export function parseCallback(body) {
  const cb = body?.Body?.stkCallback;
  if (!cb || !cb.CheckoutRequestID) return null;
  const meta = {};
  for (const item of cb.CallbackMetadata?.Item ?? []) meta[item.Name] = item.Value;
  return {
    merchantRequestId: cb.MerchantRequestID,
    checkoutRequestId: cb.CheckoutRequestID,
    resultCode: String(cb.ResultCode),
    resultDesc: cb.ResultDesc,
    amount: meta.Amount != null ? Number(meta.Amount) : null,
    receipt: meta.MpesaReceiptNumber ?? null,
    phone: meta.PhoneNumber != null ? String(meta.PhoneNumber) : null,
  };
}

/**
 * Applies a final payment outcome. Idempotent: only a payment still in 'pending'
 * is updated, so duplicate callbacks / polls cannot double-apply.
 */
export async function applyPaymentResult(checkoutRequestId, { success, receipt, amount, resultCode, resultDesc, raw }) {
  return withTransaction(async (conn) => {
    const [[payment]] = await conn.execute('SELECT * FROM payments WHERE checkout_request_id = ? FOR UPDATE', [
      checkoutRequestId,
    ]);
    if (!payment) return { applied: false, reason: 'unknown_checkout_request' };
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
