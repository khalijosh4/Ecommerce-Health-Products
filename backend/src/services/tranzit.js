// Tranzit STK Push integration.
// The customer pays straight into our own till, paybill or bank account (the "receiver").
import crypto from 'node:crypto';
import { config } from '../config.js';

function authHeaders() {
  return {
    Authorization: `Bearer ${config.tranzit.apiToken}`,
    'Content-Type': 'application/json',
  };
}

function receiverPayload() {
  const t = config.tranzit;
  if (t.receiverId) return t.receiverId;
  const receiver = { type: t.receiverType, number: t.receiverNumber || undefined, name: t.receiverName || undefined };
  if (t.receiverAccountNumber) receiver.account_number = t.receiverAccountNumber;
  if (t.receiverType === 'bank' && t.receiverBank) receiver.bank = t.receiverBank;
  return receiver;
}

/**
 * account_reference is only for a paybill without a fixed account number. For any other
 * receiver it must stay out, so the money can only go to the account that was set up.
 */
function accountReferenceFor(orderReference) {
  const t = config.tranzit;
  if (t.accountReference) return t.accountReference;
  if (t.receiverType === 'paybill' && !t.receiverAccountNumber) return orderReference;
  return undefined;
}

async function tranzitPost(path, payload) {
  const res = await fetch(`${config.tranzit.baseUrl}${path}`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

async function tranzitGet(path) {
  const res = await fetch(`${config.tranzit.baseUrl}${path}`, {
    headers: authHeaders(),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

/**
 * Starts an STK push via Tranzit and returns { id }.
 *
 * When there is no clear answer (timeout, 5xx, or a 202 without an id) it asks once more with
 * the same request_id, which Tranzit answers with the same payment instead of a second prompt.
 * If that is unclear too, the error has `unconfirmed: true`: the customer may still have been
 * prompted, so the payment must stay pending and not be treated as failed.
 */
export async function stkPush({ phone, amount, reference, requestId, description, accountReference }) {
  const payload = {
    amount,
    phone_number: phone,
    receiver: receiverPayload(),
    account_reference: accountReferenceFor(accountReference),
    reference,
    request_id: requestId,
    description,
  };

  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    let res;
    try {
      res = await tranzitPost('/api/stk/push', payload);
    } catch (err) {
      lastError = err; // timeout or network error
      continue;
    }
    const { status, body } = res;
    if (body?.success && body?.data?.id) return { id: body.data.id };

    lastError = new Error(body?.message || `Tranzit answered HTTP ${status}`);
    lastError.code = body?.code;
    lastError.fields = body?.errors;
    const unclear = status >= 500 || (status >= 200 && status < 300);
    if (!unclear) throw lastError;
  }
  lastError.unconfirmed = true;
  throw lastError;
}

export async function getPayment(id) {
  const { ok, body } = await tranzitGet(`/api/stk/payments/${encodeURIComponent(id)}`);
  if (!ok || !body?.data) {
    const err = new Error(body?.message || 'Could not fetch payment status.');
    err.tranzit = body;
    throw err;
  }
  const d = body.data;
  return {
    id: d.id,
    status: d.status, // pending | paid | failed
    amount: d.amount != null ? Number(d.amount) : null,
    receipt: d.mpesa_receipt ?? null,
    resultCode: d.failure_code ?? null,
    resultDesc: d.failure_reason ?? body?.message ?? null,
    raw: d,
  };
}

export function verifyWebhookSignature(req) {
  const secret = config.tranzit.webhookSecret;
  if (!secret) return false;
  const sigHeader = String(req.headers['x-tranzit-signature'] || '');
  const idHeader = String(req.headers['x-tranzit-id'] || '');
  const rawBody = req.rawBody ?? JSON.stringify(req.body ?? {});

  const match = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(sigHeader);
  if (!match) return false;
  const [, time, sent] = match;
  if (Math.abs(Date.now() / 1000 - Number(time)) > 300) return false;

  const ours = crypto
    .createHmac('sha256', secret)
    .update(`${time}.${idHeader}.${rawBody}`)
    .digest();
  const theirs = Buffer.from(sent, 'hex');
  return ours.length === theirs.length && crypto.timingSafeEqual(ours, theirs);
}

export function parseWebhook(body) {
  const event = body?.event;
  const d = body?.data;
  if (!event || !d?.id) return null;
  return {
    event,
    id: d.id,
    status: d.status, // pending | paid | failed
    amount: d.amount != null ? Number(d.amount) : null,
    receipt: d.mpesa_receipt ?? null,
    resultCode: d.failure_code ?? null,
    resultDesc: d.failure_reason ?? null,
    requestId: d.request_id ?? null,
    raw: body,
  };
}
