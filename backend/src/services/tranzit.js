// Tranzit STK Push integration.
// Docs: see project notes / Tranzit API docs.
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
  const receiver = { type: t.receiverType, number: t.receiverNumber, name: t.receiverName || undefined };
  if (t.receiverAccountNumber) receiver.account_number = t.receiverAccountNumber;
  if (t.receiverType === 'bank' && t.receiverBank) receiver.bank = t.receiverBank;
  return receiver;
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
 * Starts an STK push via Tranzit.
 * Returns { id, status, customerMessage, raw }.
 */
export async function stkPush({ phone, amount, reference, requestId, description, accountReference }) {
  const payload = {
    amount: Math.round(amount),
    phone_number: phone,
    receiver: receiverPayload(),
    reference: reference?.slice(0, 50),
    request_id: requestId?.slice(0, 80),
    description: (description || 'Payment').slice(0, 100),
  };
  if (accountReference || config.tranzit.accountReference) {
    payload.account_reference = (accountReference || config.tranzit.accountReference).slice(0, 50);
  }

  const { ok, status, body } = await tranzitPost('/api/stk/push', payload);

  // "repeated: true" means same request_id was used before - treat as success (idempotent).
  if (body?.success && body?.data?.id) {
    return {
      id: body.data.id,
      status: body.data.status || 'pending',
      customerMessage: body.message || 'Payment request sent to your phone.',
      repeated: Boolean(body.repeated),
      raw: body,
    };
  }

  // 202 means M-Pesa slow to answer - do not resend; caller should wait/poll.
  if (status === 202) {
    const err = new Error(body?.message || 'M-Pesa is taking a moment to respond. Please wait.');
    err.code = 'pending_acceptance';
    err.tranzit = body;
    throw err;
  }

  const msg = body?.message || body?.error || 'M-Pesa request was not accepted.';
  const err = new Error(msg);
  err.tranzit = body;
  err.status = status;
  err.code = body?.code;
  throw err;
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
    reference: d.reference ?? null,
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
    reference: d.reference ?? null,
    raw: body,
  };
}
