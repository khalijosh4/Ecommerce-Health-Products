import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createBackblaze } from '../src/services/backblaze.js';
import { startFakeB2 } from './helpers/fakeB2.js';

let fake;
let b2;
const settings = { bucket: 'test-bucket', keyId: 'test-key', applicationKey: 'test-secret' };

before(async () => {
  fake = await startFakeB2({ bucket: 'test-bucket', keyId: 'test-key', secret: 'test-secret' });
  b2 = createBackblaze({ endpoint: fake.endpoint, ...settings });
});
after(() => fake.close());

test('stores, finds and returns the same bytes', async () => {
  await b2.check();
  const data = Buffer.from([0xff, 0xd8, 0xff, 0, 1, 2, 250]);
  await b2.put('products/a.jpg', data, 'image/jpeg');
  assert.equal(fake.files.get('products/a.jpg')[0].type, 'image/jpeg');
  assert.equal(await b2.exists('products/a.jpg'), true);
  assert.deepEqual(await b2.get('products/a.jpg'), data);
});

test('a missing file is null, not an error', async () => {
  assert.equal(await b2.get('products/none.jpg'), null);
  assert.equal(await b2.exists('products/none.jpg'), false);
  await b2.remove('products/none.jpg');
});

test('remove really deletes the file instead of only hiding it', async () => {
  await b2.put('products/b.png', Buffer.from('x'), 'image/png');
  await b2.remove('products/b.png');
  assert.equal(fake.files.has('products/b.png'), false);
});

test('wrong key or bucket is reported', async () => {
  await assert.rejects(createBackblaze({ endpoint: fake.endpoint, ...settings, applicationKey: 'wrong' }).check(), /403 SignatureDoesNotMatch/);
  await assert.rejects(createBackblaze({ endpoint: fake.endpoint, ...settings, bucket: 'other' }).check(), /404 NoSuchBucket/);
});
