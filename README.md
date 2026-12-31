# Mzima Wellness — e-commerce store for health products

An online store for supplements & vitamins, skincare & beauty, herbal & natural products and general wellness, with Kenya-wide delivery, M-Pesa (STK Push through Tranzit) and cash-on-delivery payments, and a protected admin area.

| Part | Tech |
|---|---|
| Frontend (`frontend/`) | React 18 + TypeScript + Vite, React Router. One app: storefront plus protected `/admin` |
| Backend (`backend/`) | Node.js 20+ and Express 5 REST API |
| Database | MySQL 8 (schema in `backend/db/migrations`, seed data in `backend/scripts/seed.js`) |
| Currency | KES |

---

## 1. Requirements

- **Node.js 20 or newer** (tested with Node 22)
- **MySQL 8.0** (MariaDB 10.6+ should also work but has not been tested)
- For live M-Pesa payments: a Tranzit token and webhook secret, a till, paybill or bank account to receive the money, and a **public HTTPS URL** for webhooks

## 2. Install

```bash
# from the project root
npm run install:all          # installs backend + frontend packages
```

## 3. Configure

### 3.1 Database user

Create a MySQL database user once, as root (in MySQL Workbench or the `mysql` client):

```sql
CREATE USER 'healthshop'@'localhost' IDENTIFIED BY 'choose-a-strong-password';
GRANT ALL PRIVILEGES ON healthshop.* TO 'healthshop'@'localhost';
FLUSH PRIVILEGES;
```

### 3.2 Backend environment

```bash
cd backend
cp .env.example .env          # Windows PowerShell: Copy-Item .env.example .env
```

Edit `backend/.env`. At minimum, set:

| Variable | What to put |
|---|---|
| `DB_USER`, `DB_PASSWORD`, `DB_NAME` | the MySQL user above (`DB_NAME=healthshop`) |
| `JWT_SECRET` | a random string of at least 32 characters. Generate one with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `STORE_NAME`, `STORE_EMAIL`, `STORE_PHONE` | your store details |

Leave `MPESA_SIMULATE=true` for local development. It lets you test M-Pesa checkout without a Tranzit token (see section 6).

### 3.3 Frontend environment (optional)

```bash
cd frontend
cp .env.example .env
```

`VITE_STORE_NAME`, `VITE_STORE_TAGLINE`, `VITE_STORE_PHONE` and `VITE_STORE_EMAIL` control the name and contact details shown on the site and on receipts.

## 4. Create the database, seed data and admin account

```bash
npm run setup:db
```

- `setup:db` runs the migrations, then seeds the **47 counties** (with placeholder delivery fees), the **4 categories** and **16 sample products**. It is safe to run again: products are only seeded into an empty table.
- **First admin.** While the store has no admin, the server prints a one-time setup code in its log each time it starts. Open `/setup` on the site, enter the code and choose the admin's email and password (at least 10 characters, with letters and numbers). The code stops working once an admin exists or the server restarts, so nobody without access to the server log can claim the store. To do it without the page, send `code`, `firstName`, `lastName`, `email` and `password` to `POST /api/setup/admin`.
- To add another admin, or reset a lost admin password, run `create-admin`. Add `--role staff` for a staff account:

```bash
npm run create-admin -- --email you@yourstore.co.ke --password "Your-Strong-Passw0rd" --first Jane --last Doe
```

## 5. Run

### Development (two terminals)

```bash
npm run dev:api     # API on http://localhost:3000 (restarts on change)
npm run dev:web     # website on http://localhost:6060 (proxies /api to the API)
```

Open http://localhost:6060, and http://localhost:6060/admin for the admin area.

### Production (one server)

```bash
npm run build       # builds frontend/dist
# set NODE_ENV=production in backend/.env, then:
npm start           # serves the API and the built site on port 3000
```

The app always listens on **port 3000**. A `PORT` variable is ignored, so leave it out.

**Dokploy / Nixpacks.** `nixpacks.toml` installs both apps and the root `package.json` selects Node 22, so no custom build commands are needed. Set the domain's container port to 3000. After a deploy that adds a file to `backend/db/migrations`, run `npm --prefix backend run migrate` in the container's terminal.

Put the server behind HTTPS (for example nginx, Caddy, or a platform such as Render or Railway). In production:
- set `NODE_ENV=production`, `COOKIE_SECURE=true`, `CORS_ORIGINS=https://your-domain`, and `TRUST_PROXY=true` if you're behind a proxy
- keep product images on **Backblaze B2**: create a *private* bucket and an application key limited to that bucket with read and write access, then set `B2_ENDPOINT`, `B2_BUCKET`, `B2_KEY_ID` and `B2_APPLICATION_KEY`. Uploads then go to the bucket automatically, older images saved in MySQL are copied over at startup, and `backend/uploads/` is only a cache. Without these settings, put `backend/uploads/` on persistent storage
- back up the MySQL database regularly

## 6. M-Pesa (STK Push through Tranzit)

### Local testing without credentials

With `MPESA_SIMULATE=true` (ignored when `NODE_ENV=production`), choosing M-Pesa at checkout creates a **simulated** STK request. The payment screen then shows **Simulate success** and **Simulate failure** buttons. No real money or phone is involved.

### Test token, then live

1. Get a test token from Tranzit (`tzs_test_...`). No phone rings and no money moves.
2. In `backend/.env`, set:
   ```
   TRANZIT_API_TOKEN=tzs_test_...
   TRANZIT_WEBHOOK_SECRET=...
   TRANZIT_RECEIVER_TYPE=till         # till, paybill or bank
   TRANZIT_RECEIVER_NUMBER=5123456
   ```
   For a saved receiver, set only `TRANZIT_RECEIVER_ID=RCV-...` instead of the type and number. A bank also needs `TRANZIT_RECEIVER_BANK` and `TRANZIT_RECEIVER_ACCOUNT_NUMBER`. For a paybill without an account number, the order number is sent as the account; with a saved paybill of that kind, set `TRANZIT_RECEIVER_TYPE=paybill` too.
3. Give Tranzit your webhook address: `https://your-domain/api/webhooks/tranzit`.
4. Restart. The startup log shows `M-Pesa: Tranzit, TEST token`.
5. Try the test numbers: `0700000001` cancels, `0700000002` has too little money, `0700000003` stays pending, any other number pays.
6. To go live, change to the `tzs_live_...` token. **Never leave a test token on the public store**: orders would be marked paid with no money received.

**How payments are verified.** A webhook is accepted only when its HMAC signature is valid and less than 5 minutes old, it refers to a payment this server created, and the amount is not less than the order total. If the webhook has not arrived, the payment page polls and the API asks Tranzit for the result.

Updates are idempotent, so duplicate webhooks do nothing. Each attempt is saved with its own `request_id` before the prompt is sent, so a slow answer never causes a second prompt or a lost payment.

Unpaid M-Pesa orders hold their stock for `UNPAID_ORDER_EXPIRY_MINUTES` (default 60). After that they are cancelled automatically and the stock is returned. If a verified payment arrives after that, it is still recorded and flagged "refund required" in the admin payments list.

## 7. Features

**Storefront**
- responsive homepage, category pages, search, filters (price, availability, on offer, brand) and sorting
- product pages with an image gallery, stock status and optional ingredients / how-to-use / warnings tabs
- cart drawer and cart page, re-priced live against the server
- wishlist (requires sign-in), registration and login, profile and password change
- saved delivery addresses
- checkout with delivery fee by county
- M-Pesa STK Push or cash on delivery
- order history, tracking timeline, cancellation (unpaid pending orders), and printable receipts (print or save as PDF)

**Admin (`/admin`)**, with roles enforced by the API:

| Area | Staff | Admin |
|---|---|---|
| Dashboard, orders (status workflow and tracking notes), payments, products (CRUD, images, stock adjustments), categories, reports (CSV export) | ✓ | ✓ |
| Viewing delivery fees | ✓ | ✓ |
| Editing delivery fees, marking payments paid or refunded by hand, customers (roles, disable accounts), audit log | | ✓ |

The order status workflow is `pending → confirmed → processing → shipped → delivered`, and an order can be cancelled up to `shipped`. Cancelling returns stock to inventory. Marking a cash-on-delivery order "delivered" also marks it paid.

## 8. Security measures

- passwords hashed with bcrypt (cost 12)
- login uses an httpOnly, SameSite=Lax JWT cookie, and the user is re-checked on every request so role changes and disabled accounts take effect immediately
- every admin route is protected on the backend with role checks (`staff` / `admin`), not only in the UI
- all input validated with zod; SQL uses parameterised queries only
- Helmet security headers including a Content-Security-Policy; rate limits on login, registration and payment requests
- image uploads limited to JPG, PNG and WEBP, checked by file signature, given random filenames, with a size limit
- no secrets in code: all configuration comes from `.env` (see `.env.example`)
- product stock can't go negative (guarded updates inside transactions), and editing a product never overwrites stock; stock changes go through the audited **Adjust stock** action
- admin actions are written to `audit_logs`

## 9. Tests

There are three suites:

| Suite | What it covers | Command |
|---|---|---|
| Unit | Tranzit push request, retries, webhook signature and parsing, fixed port, phone normalisation | `npm run test:unit` (no server needed) |
| API end-to-end (`backend/tests/`) | catalogue, auth, access control, addresses and wishlist, cash-on-delivery and simulated M-Pesa orders, webhook rejection, stock handling, admin workflow, unique slugs and SKUs, reports, audit log | `npm test` |
| Browser end-to-end (`e2e/ui-flow.mjs`) | a real browser at phone and desktop sizes: search, add to bag, register, add an address, checkout, simulated M-Pesa payment, receipt, wishlist, order history, admin order processing and tracking, product creation and stock adjustment, every admin section; fails on any browser console error | `npm run test:ui` (uses your installed Microsoft Edge; set `BROWSER_CHANNEL=chrome` for Chrome) |

**Run the end-to-end suites only against a test database**, because they create users, orders and products. Start the API with `MPESA_SIMULATE=true` against a seeded test database, then:

```bash
# bash
API_URL=http://localhost:3000 BASE_URL=http://localhost:3000 ADMIN_EMAIL=... ADMIN_PASSWORD=... npm test
# PowerShell: set each first, e.g.  $env:ADMIN_EMAIL="..."; then  npm test
```

The browser suite needs the built frontend served by the API (`npm run build`, then start the API).

## 10. Before you go live: content to replace

- **Sample products.** The 16 seeded products, their SVG placeholder images and the "Sample Brand" names are placeholders. Replace them with your real products, photos, prices and stock. Enter ingredients, directions and warnings **only from verified manufacturer information**, and do not add health claims.
- **Delivery fees.** Seeded county fees (Nairobi KES 250, nearby counties KES 350, most counties KES 500, remote counties KES 800) are placeholders. Set real fees in Admin → Delivery fees.
- **Returns policy.** The text on `/delivery` (in `frontend/src/pages/Static.tsx`) is a generic draft. Replace it with your own policy.
- **Store details.** Set the name, phone and email in both `.env` files.
- **Regulatory.** Check which of your products need Pharmacy and Poisons Board or KEBS approval and labelling before you list them.

## 11. Project structure

```
backend/
  src/            app.js, server.js, config.js, db.js
    routes/       auth, catalog, account, orders, payments, admin
    services/     orders (pricing, stock), payments (results), tranzit (STK push)
    middleware/   auth/roles, errors, audit
  db/migrations/  SQL schema
  scripts/        migrate.js, seed.js, create-admin.js
  tests/          end-to-end API tests
frontend/
  src/pages/      storefront pages
  src/admin/      admin pages (lazy-loaded)
  src/components/ shared UI, cart drawer, address form, M-Pesa payment
  src/context/    auth, cart, wishlist, toasts
```
"# Ecommerce-Health-Products" 
