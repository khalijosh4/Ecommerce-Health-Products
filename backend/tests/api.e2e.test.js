// End-to-end API tests. Run against a running API connected to a TEST database
// (seeded with `npm run setup`) with MPESA_SIMULATE=true:
//   API_URL=http://localhost:4000 ADMIN_EMAIL=... ADMIN_PASSWORD=... MPESA_CALLBACK_TOKEN=... npm test
// These tests create users and orders; never point them at production.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

const API = (process.env.API_URL || 'http://localhost:4000') + '/api';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD for an admin account in the test database.');
}

/** Minimal cookie-jar client. */
function client() {
  let cookie = '';
  return async function call(method, path, body) {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
  };
}

const customer = client();
const admin = client();
const anon = client();
const email = `customer_${Date.now()}@test.local`;
let products;
let addressId;

before(async () => {
  const r = await admin('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  assert.equal(r.status, 200, 'admin login should succeed');
});

test('health + catalog', async () => {
  assert.equal((await anon('GET', '/health')).status, 200);
  const cats = await anon('GET', '/categories');
  assert.ok(cats.data.categories.length >= 1);
  const list = await anon('GET', '/products?limit=48&inStock=true');
  assert.equal(list.status, 200);
  products = list.data.products;
  assert.ok(products.length >= 2);
  assert.ok(products.every((p) => p.inStock));
  const sorted = await anon('GET', '/products?sort=price_asc&limit=48');
  const prices = sorted.data.products.map((p) => p.price);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  const search = await anon('GET', `/products?q=${encodeURIComponent(products[0].name.split(' ')[0])}`);
  assert.ok(search.data.products.length >= 1);
  const detail = await anon('GET', `/products/${products[0].slug}`);
  assert.equal(detail.data.product.id, products[0].id);
  assert.equal((await anon('GET', '/products/does-not-exist')).status, 404);
});

test('registration validation and auth', async () => {
  const bad = await customer('POST', '/auth/register', { firstName: '', lastName: 'X', email: 'nope', password: 'short' });
  assert.equal(bad.status, 400);
  assert.ok(bad.data.fields.length >= 2);
  const r = await customer('POST', '/auth/register', {
    firstName: 'Test',
    lastName: 'Customer',
    email,
    phone: '0712345678',
    password: 'Password123',
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.user.phone, '254712345678');
  assert.equal(r.data.user.role, 'customer');
  const dup = await anon('POST', '/auth/register', { firstName: 'A', lastName: 'B', email, password: 'Password123' });
  assert.equal(dup.status, 409);
  const wrong = await anon('POST', '/auth/login', { email, password: 'WrongPass1' });
  assert.equal(wrong.status, 401);
  const me = await customer('GET', '/auth/me');
  assert.equal(me.data.user.email, email);
});

test('customers cannot use admin APIs; anonymous cannot use account APIs', async () => {
  assert.equal((await customer('GET', '/admin/orders')).status, 403);
  assert.equal((await customer('POST', '/admin/products', {})).status, 403);
  assert.equal((await anon('GET', '/admin/dashboard')).status, 401);
  assert.equal((await anon('GET', '/account/addresses')).status, 401);
  assert.equal((await anon('POST', '/orders', {})).status, 401);
});

test('addresses + wishlist', async () => {
  const counties = await anon('GET', '/delivery/counties');
  assert.equal(counties.data.counties.length, 47);
  const nairobi = counties.data.counties.find((c) => c.name === 'Nairobi');
  const r = await customer('POST', '/account/addresses', {
    recipientName: 'Test Customer',
    phone: '0712345678',
    countyId: nairobi.id,
    town: 'Westlands',
    street: 'Example Road, House 1',
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.addresses[0].isDefault, true);
  addressId = r.data.addresses[0].id;
  const w = await customer('POST', `/account/wishlist/${products[0].id}`);
  assert.equal(w.data.items.length, 1);
  const w2 = await customer('DELETE', `/account/wishlist/${products[0].id}`);
  assert.equal(w2.data.items.length, 0);
});

test('cash on delivery order: stock decrement, cancel restocks', async () => {
  const p = products[0];
  const before = (await anon('GET', `/products/${p.slug}`)).data.product.stockQuantity;
  const quote = await anon('POST', '/cart/quote', { items: [{ productId: p.id, quantity: 2 }] });
  assert.equal(quote.data.subtotal, p.price * 2);

  const o = await customer('POST', '/orders', { items: [{ productId: p.id, quantity: 2 }], addressId, paymentMethod: 'cod' });
  assert.equal(o.status, 201, JSON.stringify(o.data));
  assert.equal(o.data.order.subtotal, p.price * 2);
  assert.equal(o.data.order.total, o.data.order.subtotal + o.data.order.deliveryFee);
  const after = (await anon('GET', `/products/${p.slug}`)).data.product.stockQuantity;
  assert.equal(after, before - 2);

  const mine = await customer('GET', '/orders');
  assert.ok(mine.data.orders.some((x) => x.orderNumber === o.data.order.orderNumber));

  const c = await customer('POST', `/orders/${o.data.order.orderNumber}/cancel`);
  assert.equal(c.data.order.status, 'cancelled');
  assert.equal((await anon('GET', `/products/${p.slug}`)).data.product.stockQuantity, before);
});

test('cannot order more than stock', async () => {
  const p = products[1];
  const r = await customer('POST', '/orders', { items: [{ productId: p.id, quantity: 99 }], addressId, paymentMethod: 'cod' });
  if (p.stockQuantity < 99) {
    assert.equal(r.status, 409);
    assert.ok(Array.isArray(r.data.details));
  }
});

test('M-Pesa (simulated) payment confirms order', async () => {
  const p = products[1];
  const o = await customer('POST', '/orders', { items: [{ productId: p.id, quantity: 1 }], addressId, paymentMethod: 'mpesa' });
  assert.equal(o.status, 201);
  const num = o.data.order.orderNumber;
  const stk = await customer('POST', '/payments/mpesa/stk', { orderNumber: num, phone: '0712345678' });
  assert.equal(stk.status, 200, JSON.stringify(stk.data));
  assert.equal(stk.data.simulated, true);
  const status = await customer('GET', `/payments/mpesa/status/${stk.data.checkoutRequestId}`);
  assert.equal(status.data.status, 'pending');
  const sim = await customer('POST', `/payments/mpesa/simulate/${stk.data.checkoutRequestId}`, { outcome: 'success' });
  assert.equal(sim.data.status, 'paid');
  const detail = await customer('GET', `/orders/${num}`);
  assert.equal(detail.data.order.paymentStatus, 'paid');
  assert.equal(detail.data.order.status, 'confirmed');
  const again = await customer('POST', '/payments/mpesa/stk', { orderNumber: num, phone: '0712345678' });
  assert.equal(again.status, 400);
});

test('M-Pesa callback rejects bad token and unknown checkout ids', async () => {
  const bad = await anon('POST', '/payments/mpesa/callback/wrong-token', { Body: { stkCallback: {} } });
  assert.equal(bad.status, 403);
  if (process.env.MPESA_CALLBACK_TOKEN) {
    const unknown = await anon('POST', `/payments/mpesa/callback/${process.env.MPESA_CALLBACK_TOKEN}`, {
      Body: { stkCallback: { CheckoutRequestID: 'ws_CO_UNKNOWN', ResultCode: 1, ResultDesc: 'x' } },
    });
    assert.equal(unknown.status, 200);
    assert.equal(unknown.data.ResultCode, 0);
  }
});

test('admin: product CRUD, stock adjust, order workflow, reports, audit log', async () => {
  const cats = await admin('GET', '/admin/categories');
  const sku = `TEST-${Date.now()}`;
  const created = await admin('POST', '/admin/products', {
    name: `Test Product ${sku}`,
    sku,
    categoryId: cats.data.categories[0].id,
    price: 500,
    stockQuantity: 10,
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const id = created.data.id;
  const invalid = await admin('POST', '/admin/products', { name: 'X', sku: '', price: -1, stockQuantity: 1 });
  assert.equal(invalid.status, 400);
  const upd = await admin('PUT', `/admin/products/${id}`, { name: `Test Product ${sku}`, sku, price: 450, compareAtPrice: 500, stockQuantity: 999 });
  assert.equal((await admin('GET', `/admin/products/${id}`)).data.product.stockQuantity, 10, 'PUT must not change stock');
  assert.equal(upd.status, 200, JSON.stringify(upd.data));
  const adj = await admin('POST', `/admin/products/${id}/stock`, { change: -2, reason: 'Damaged' });
  assert.equal(adj.data.stockQuantity, 8);
  const tooLow = await admin('POST', `/admin/products/${id}/stock`, { change: -100, reason: 'x test' });
  assert.equal(tooLow.status, 400);

  // Order workflow on a fresh COD order
  const o = await customer('POST', '/orders', { items: [{ productId: id, quantity: 1 }], addressId, paymentMethod: 'cod' });
  const oid = o.data.order.id;
  const skip = await admin('PUT', `/admin/orders/${oid}/status`, { status: 'delivered' });
  assert.equal(skip.status, 400);
  for (const s of ['confirmed', 'processing', 'shipped', 'delivered']) {
    const r = await admin('PUT', `/admin/orders/${oid}/status`, { status: s, note: `to ${s}` });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.order.status, s);
  }
  const done = await admin('GET', `/admin/orders/${oid}`);
  assert.equal(done.data.order.paymentStatus, 'paid', 'COD becomes paid on delivery');
  assert.equal(done.data.order.history.length, 5);

  // Product with orders is archived, not deleted
  const del = await admin('DELETE', `/admin/products/${id}`);
  assert.equal(del.data.archived, true);
  // Product without orders is deleted
  const sku2 = `TEST2-${Date.now()}`;
  const c2 = await admin('POST', '/admin/products', { name: `Throwaway ${sku2}`, sku: sku2, price: 100, stockQuantity: 1 });
  const del2 = await admin('DELETE', `/admin/products/${c2.data.id}`);
  assert.equal(del2.data.archived, false);

  const dash = await admin('GET', '/admin/dashboard');
  assert.equal(dash.status, 200);
  const rep = await admin('GET', '/admin/reports');
  assert.equal(rep.status, 200);
  assert.equal(rep.data.daily.length, 30);
  const pays = await admin('GET', '/admin/payments?method=mpesa');
  assert.ok(pays.data.payments.length >= 1);
  const logs = await admin('GET', '/admin/audit-logs?entityType=product');
  assert.ok(logs.data.logs.some((l) => l.action === 'product.create'));
  const custs = await admin('GET', `/admin/customers?q=${encodeURIComponent(email)}`);
  assert.equal(custs.data.customers.length, 1);
});

test('admin: duplicate product names get unique slugs; duplicate SKU is a field error', async () => {
  const name = `Same Name ${Date.now()}`;
  const a = await admin('POST', '/admin/products', { name, sku: `DUPA-${Date.now()}`, price: 100, stockQuantity: 1 });
  const b = await admin('POST', '/admin/products', { name, sku: `DUPB-${Date.now()}`, price: 100, stockQuantity: 1 });
  assert.equal(a.status, 201);
  assert.equal(b.status, 201, JSON.stringify(b.data));
  const pa = (await admin('GET', `/admin/products/${a.data.id}`)).data.product;
  const pb = (await admin('GET', `/admin/products/${b.data.id}`)).data.product;
  assert.notEqual(pa.slug, pb.slug);
  const dup = await admin('POST', '/admin/products', { name: 'Another', sku: pa.sku, price: 1, stockQuantity: 0 });
  assert.equal(dup.status, 400);
  assert.equal(dup.data.fields[0].path, 'sku');
  await admin('DELETE', `/admin/products/${a.data.id}`);
  await admin('DELETE', `/admin/products/${b.data.id}`);
});
