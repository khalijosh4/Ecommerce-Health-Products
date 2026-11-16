import { chromium } from 'playwright-core';

// Browser end-to-end test. Needs a running store (TEST database, seeded, MPESA_SIMULATE=true).
//   BASE_URL=http://localhost:4000 ADMIN_EMAIL=... ADMIN_PASSWORD=... npm test
// Uses an installed Microsoft Edge (BROWSER_CHANNEL=chrome to use Chrome instead).
const BASE = process.env.BASE_URL || 'http://localhost:4000';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) { console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD'); process.exit(1); }
const shots = process.argv[2];
const errors = [];
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });

async function newPage(viewport) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && !/status of 4(00|01|09)/.test(m.text()) && errors.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => r.url().includes('/api/') && r.status() >= 500 && errors.push(`5xx ${r.url()}`));
  return page;
}
const step = (s) => console.log('✓', s);

try {
  // ---------- Customer journey (mobile viewport) ----------
  const page = await newPage({ width: 390, height: 844 });
  await page.goto(BASE + '/');
  await page.getByRole('heading', { name: /Feel your best/ }).waitFor();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (overflow > 0) throw new Error(`horizontal overflow on mobile: ${overflow}px`);
  step('home renders on mobile, no horizontal overflow');

  // search
  await page.getByRole('button', { name: 'Search' }).first().click();
  await page.getByRole('searchbox', { name: 'Search products' }).fill('vitamin');
  await page.getByRole('searchbox', { name: 'Search products' }).press('Enter');
  await page.getByRole('heading', { name: /Results for “vitamin”/ }).waitFor();
  await page.getByRole('link', { name: 'Vitamin D3 Softgels' }).first().click();
  await page.getByRole('heading', { level: 1, name: 'Vitamin D3 Softgels' }).waitFor();
  step('search → product page');

  await page.locator('.pdp-actions').getByRole('button', { name: 'Increase quantity' }).click();
  await page.locator('.pdp-add').click();
  await page.getByRole('complementary', { name: 'Shopping bag' }).getByText('Vitamin D3 Softgels').waitFor();
  step('add 2 to bag, drawer opens');
  await page.getByRole('button', { name: 'Checkout' }).click();

  // redirected to login → register
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
  await page.getByRole('link', { name: 'Create an account' }).click();
  const email = `ui_${Date.now()}@test.local`;
  await page.getByLabel('First name').fill('Wanjiku');
  await page.getByLabel('Last name').fill('Tester');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Phone (optional)').fill('0722000111');
  await page.getByLabel('Password', { exact: true }).fill('weak');
  await page.getByLabel('Confirm password').fill('weak');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByText('Password must be at least 8 characters.').waitFor();
  step('registration shows validation error');
  await page.getByLabel('Password', { exact: true }).fill('GoodPass123');
  await page.getByLabel('Confirm password').fill('GoodPass123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('heading', { name: 'Checkout' }).waitFor();
  step('register → returned to checkout');

  // new address
  await page.getByRole('button', { name: 'Use this address' }).click();
  await page.getByText('Select a county.').or(page.getByText('Town / area is required.')).first().waitFor();
  await page.getByLabel('County').selectOption({ label: 'Kisumu' });
  await page.getByLabel('Town / area').fill('Milimani');
  await page.getByLabel('Street, building & house no.').fill('Test Lane, Apt 4');
  await page.getByRole('button', { name: 'Use this address' }).click();
  await page.getByText('Test Lane, Apt 4, Milimani, Kisumu').waitFor();
  const total = await page.locator('.summary .total strong').textContent();
  step(`address saved; total shown ${total}`);

  await page.getByRole('button', { name: 'Place order & pay' }).click();
  await page.getByRole('heading', { name: 'Complete your payment' }).waitFor();
  await page.getByRole('button', { name: 'Send payment request' }).click();
  await page.getByRole('button', { name: 'Simulate success' }).click();
  await page.getByText('Thank you for your order!').waitFor({ timeout: 15000 });
  await page.getByText('Your payment has been received').waitFor();
  step('M-Pesa (simulated) paid → order confirmed page');
  if (shots) await page.screenshot({ path: `${shots}/ui-order-mobile.png`, fullPage: true });

  const cartCount = await page.getByRole('button', { name: /Bag, 0 items/ }).count();
  if (!cartCount) throw new Error('cart not cleared after order');
  step('cart cleared');

  await page.getByRole('link', { name: 'Receipt' }).click();
  await page.getByRole('heading', { name: 'RECEIPT' }).waitFor();
  step('receipt page');
  const orderNumber = (await page.locator('.receipt-head .right div').first().textContent()).trim();

  // wishlist + account
  await page.goto(BASE + '/shop/herbal-natural');
  await page.getByRole('button', { name: 'Save to wishlist' }).first().click();
  await page.getByText('Saved to your wishlist').waitFor();
  await page.goto(BASE + '/wishlist');
  await page.locator('.product-card').first().waitFor();
  step('wishlist add/view');
  await page.goto(BASE + '/account/orders');
  await page.getByText(orderNumber).waitFor();
  step('order history lists order');

  // non-admin blocked from /admin
  await page.goto(BASE + '/admin');
  await page.waitForURL(BASE + '/');
  step('customer redirected away from /admin');

  // ---------- Admin (desktop) ----------
  const admin = await newPage({ width: 1366, height: 900 });
  await admin.goto(BASE + '/login');
  await admin.getByLabel('Email').fill(ADMIN_EMAIL);
  await admin.getByLabel('Password').fill(ADMIN_PASSWORD);
  await admin.getByRole('button', { name: 'Sign in' }).click();
  await admin.getByRole('heading', { name: 'Dashboard' }).waitFor();
  step('admin login → dashboard');
  await admin.getByRole('link', { name: 'Orders' }).first().click();
  await admin.getByRole('textbox', { name: 'Search orders' }).fill(orderNumber);
  await admin.getByRole('textbox', { name: 'Search orders' }).press('Enter');
  await admin.getByRole('link', { name: orderNumber }).click();
  await admin.getByRole('button', { name: 'Mark processing' }).click();
  await admin.getByText('Order marked as processing').waitFor();
  await admin.getByLabel('Tracking info shown to customer').fill('Sent via G4S, ref 12345');
  await admin.getByRole('button', { name: 'Mark out for delivery' }).click();
  await admin.getByText('Order marked as out for delivery').waitFor();
  step('admin progressed order to shipped with tracking');

  // customer sees tracking
  await page.goto(BASE + `/account/orders/${orderNumber}`);
  await page.getByText('Sent via G4S, ref 12345').waitFor();
  step('customer sees tracking note');

  // admin creates product
  await admin.goto(BASE + '/admin/products/new');
  await admin.getByLabel('Product name').fill('UI Test Balm');
  await admin.getByLabel('SKU').fill(`UI-${Date.now()}`);
  await admin.getByLabel('Price (KES)', { exact: true }).fill('799');
  await admin.getByLabel('Opening stock').fill('7');
  await admin.getByLabel('Category').selectOption({ label: 'Skincare & Beauty' });
  await admin.getByRole('button', { name: 'Create product' }).click();
  await admin.getByText('Product created').waitFor();
  await admin.getByRole('button', { name: 'Adjust stock' }).click();
  await admin.getByLabel('Change (+ to add, − to remove)').fill('3');
  await admin.getByRole('button', { name: 'Update stock' }).click();
  await admin.getByText('Stock updated to 10').waitFor();
  step('admin created product and adjusted stock');
  for (const [link, heading] of [
    ['Payments', 'Payments'],
    ['Categories', 'Categories'],
    ['Customers', 'Customers'],
    ['Reports', 'Reports'],
    ['Delivery fees', 'Delivery fees'],
    ['Audit log', 'Audit log'],
  ]) {
    await admin.getByRole('link', { name: link }).click();
    await admin.getByRole('heading', { level: 1, name: heading }).waitFor();
  }
  step('all admin sections load');
  if (shots) await admin.screenshot({ path: `${shots}/ui-audit.png` });
} catch (e) {
  errors.push(`FAILED: ${e.message.split('\n').slice(0, 4).join(' | ')}`);
  let i = 0;
  if (shots) for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${shots}/fail-${i++}.png` }).catch(() => {});
} finally {
  await browser.close();
}
if (errors.length) {
  console.log('\nProblems:\n' + errors.join('\n'));
  process.exit(1);
}
console.log('\nALL UI STEPS PASSED, no console errors');
