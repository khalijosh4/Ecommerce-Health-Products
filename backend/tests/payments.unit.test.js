// Unit tests for the Tranzit client and helpers (Tranzit is stubbed; no network or database).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.JWT_SECRET ||= 'unit-test-secret-unit-test-secret-123';
process.env.DB_USER ||= 'unit';
process.env.DB_NAME ||= 'unit';
process.env.PORT = '9999';

const { config, tranzitConfigured } = await import('../src/config.js');
const tranzit = await import('../src/services/tranzit.js');
const { normalizeKenyanPhone } = await import('../src/utils/helpers.js');
const { pool } = await import('../src/db.js');

const SECRET = 'unit-webhook-secret';
let calls;
function stubFetch(...answers) {
  calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, headers: init.headers, body: init.body && JSON.parse(init.body) });
    const a = answers[Math.min(calls.length, answers.length) - 1];
    if (a instanceof Error) throw a;
    return new Response(JSON.stringify(a.body), { status: a.status });
  };
}
const ok = { status: 201, body: { success: true, data: { id: 'STK-1', status: 'pending' } } };
const push = () =>
  tranzit.stkPush({ phone: '254712345678', amount: 500, reference: 'MW-1', requestId: 'ord-1-a', description: 'Order MW-1', accountReference: 'MW1' });

beforeEach(() => {
  Object.assign(config.tranzit, {
    apiToken: 'tzs_test_unit', baseUrl: 'https://tranzit.invalid', webhookSecret: SECRET, receiverId: '',
    receiverType: 'till', receiverNumber: '5123456', receiverAccountNumber: '', receiverBank: '', receiverName: '', accountReference: '',
  });
});

test('port is always 3000, whatever PORT says', () => assert.equal(config.port, 3000));

test('needs a token and a complete receiver', () => {
  assert.equal(tranzitConfigured(), true);
  config.tranzit.receiverNumber = '';
  assert.equal(tranzitConfigured(), false);
  config.tranzit.receiverId = 'RCV-1';
  assert.equal(tranzitConfigured(), true);
  config.tranzit.apiToken = '';
  assert.equal(tranzitConfigured(), false);
});

test('push sends the documented request and no account_reference to a till', async () => {
  stubFetch(ok);
  assert.deepEqual(await push(), { id: 'STK-1' });
  assert.equal(calls[0].url, 'https://tranzit.invalid/api/stk/push');
  assert.equal(calls[0].headers.Authorization, 'Bearer tzs_test_unit');
  assert.deepEqual(calls[0].body, {
    amount: 500, phone_number: '254712345678', receiver: { type: 'till', number: '5123456' },
    reference: 'MW-1', request_id: 'ord-1-a', description: 'Order MW-1',
  });
});

test('account_reference is only sent for a paybill without a fixed account', async () => {
  stubFetch(ok);
  config.tranzit.receiverType = 'paybill';
  await push();
  assert.equal(calls[0].body.account_reference, 'MW1');
  config.tranzit.receiverAccountNumber = 'SHOP';
  await push();
  assert.equal(calls[1].body.account_reference, undefined);
  assert.equal(calls[1].body.receiver.account_number, 'SHOP');
});

test('an unclear answer is retried once with the same request_id', async () => {
  stubFetch(new Error('timeout'), { status: 200, body: { ...ok.body, repeated: true } });
  assert.deepEqual(await push(), { id: 'STK-1' });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.request_id, calls[1].body.request_id);
  stubFetch({ status: 202, body: { success: true } });
  await assert.rejects(push(), (e) => e.unconfirmed === true);
  assert.equal(calls.length, 2);
});

test('a clear refusal is not retried and keeps its code', async () => {
  stubFetch({ status: 409, body: { success: false, message: 'Busy', code: 'prompt_open' } });
  await assert.rejects(push(), (e) => e.code === 'prompt_open' && !e.unconfirmed);
  assert.equal(calls.length, 1);
});

test('webhook signature: valid, tampered, old, missing', () => {
  const now = Math.floor(Date.now() / 1000);
  const rawBody = '{"event":"ping"}';
  const req = (time, body = rawBody) => ({
    rawBody: body,
    headers: {
      'x-tranzit-id': 'wh-1',
      'x-tranzit-signature': `t=${time},v1=${crypto.createHmac('sha256', SECRET).update(`${time}.wh-1.${rawBody}`).digest('hex')}`,
    },
  });
  assert.equal(tranzit.verifyWebhookSignature(req(now)), true);
  assert.equal(tranzit.verifyWebhookSignature(req(now, '{"event":"x"}')), false);
  assert.equal(tranzit.verifyWebhookSignature(req(now - 301)), false);
  assert.equal(tranzit.verifyWebhookSignature({ headers: {}, rawBody }), false);
  config.tranzit.webhookSecret = '';
  assert.equal(tranzit.verifyWebhookSignature(req(now)), false);
});

test('parses webhooks and rejects junk', () => {
  const cb = tranzit.parseWebhook({
    event: 'payment.paid',
    data: { id: 'STK-1', status: 'paid', amount: 500, mpesa_receipt: 'TLF4X8K2QP', request_id: 'ord-1-a' },
  });
  assert.equal(cb.id, 'STK-1');
  assert.equal(cb.receipt, 'TLF4X8K2QP');
  assert.equal(cb.requestId, 'ord-1-a');
  assert.equal(tranzit.parseWebhook({}), null);
  assert.equal(tranzit.parseWebhook(null), null);
});

test('Kenyan phone normalisation', () => {
  assert.equal(normalizeKenyanPhone('0712 345 678'), '254712345678');
  assert.equal(normalizeKenyanPhone('+254 110 000 111'), '254110000111');
  assert.equal(normalizeKenyanPhone('712345678'), '254712345678');
  assert.equal(normalizeKenyanPhone('0612345678'), null);
  assert.equal(normalizeKenyanPhone('12345'), null);
});

test.after(() => pool.end());
