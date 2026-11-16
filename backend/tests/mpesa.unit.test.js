// Unit tests for the pure M-Pesa helpers (no network / database calls are made).
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET ||= 'unit-test-secret-unit-test-secret-123';
process.env.DB_USER ||= 'unit';
process.env.DB_NAME ||= 'unit';
process.env.MPESA_CALLBACK_TOKEN = 'unit-callback-token-abc';

const { darajaTimestamp, parseCallback, verifyCallbackToken } = await import('../src/services/mpesa.js');
const { normalizeKenyanPhone } = await import('../src/utils/helpers.js');
const { pool } = await import('../src/db.js');

test('Daraja timestamp is Kenya time (UTC+3), YYYYMMDDHHmmss', () => {
  assert.equal(darajaTimestamp(new Date('2026-01-31T22:15:09Z')), '20260201011509');
});

test('parses a successful STK callback (Daraja sample shape)', () => {
  const cb = parseCallback({
    Body: {
      stkCallback: {
        MerchantRequestID: '29115-34620561-1',
        CheckoutRequestID: 'ws_CO_191220191020363925',
        ResultCode: 0,
        ResultDesc: 'The service request is processed successfully.',
        CallbackMetadata: {
          Item: [
            { Name: 'Amount', Value: 1.0 },
            { Name: 'MpesaReceiptNumber', Value: 'NLJ7RT61SV' },
            { Name: 'TransactionDate', Value: 20191219102115 },
            { Name: 'PhoneNumber', Value: 254708374149 },
          ],
        },
      },
    },
  });
  assert.equal(cb.checkoutRequestId, 'ws_CO_191220191020363925');
  assert.equal(cb.resultCode, '0');
  assert.equal(cb.amount, 1);
  assert.equal(cb.receipt, 'NLJ7RT61SV');
  assert.equal(cb.phone, '254708374149');
});

test('parses a cancelled STK callback and rejects junk', () => {
  const cb = parseCallback({ Body: { stkCallback: { CheckoutRequestID: 'ws_CO_1', ResultCode: 1032, ResultDesc: 'Request cancelled by user' } } });
  assert.equal(cb.resultCode, '1032');
  assert.equal(cb.receipt, null);
  assert.equal(parseCallback({}), null);
  assert.equal(parseCallback(null), null);
});

test('callback token check is exact', () => {
  assert.equal(verifyCallbackToken('unit-callback-token-abc'), true);
  assert.equal(verifyCallbackToken('unit-callback-token-abd'), false);
  assert.equal(verifyCallbackToken(''), false);
  assert.equal(verifyCallbackToken(undefined), false);
});

test('Kenyan phone normalisation', () => {
  assert.equal(normalizeKenyanPhone('0712 345 678'), '254712345678');
  assert.equal(normalizeKenyanPhone('+254 110 000 111'), '254110000111');
  assert.equal(normalizeKenyanPhone('712345678'), '254712345678');
  assert.equal(normalizeKenyanPhone('0612345678'), null);
  assert.equal(normalizeKenyanPhone('12345'), null);
});

test.after(() => pool.end());
