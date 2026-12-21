# Mzima Wellness — e-commerce store for health products

An online store for supplements & vitamins, skincare & beauty, herbal & natural products and general wellness, with Kenya-wide delivery, M-Pesa (Daraja STK Push) and cash-on-delivery payments, and a protected admin area.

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
- For live M-Pesa payments: a Safaricom Daraja app (consumer key and secret), a shortcode and passkey, and a **public HTTPS URL** for callbacks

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

Leave `MPESA_SIMULATE=true` for local development. It lets you test M-Pesa checkout without Daraja credentials (see section 6).

### 3.3 Frontend environment (optional)

```bash
cd frontend
cp .env.example .env
```

`VITE_STORE_NAME`, `VITE_STORE_TAGLINE`, `VITE_STORE_PHONE` and `VITE_STORE_EMAIL` control the name and contact details shown on the site and on receipts.

## 4. Create the database, seed data and admin account

```bash
npm run setup:db
npm run create-admin -- --email you@yourstore.co.ke --password "Your-Strong-Passw0rd" --first Jane --last Doe
```

- `setup:db` runs the migrations, then seeds the **47 counties** (with placeholder delivery fees), the **4 categories** and **16 sample products**. It is safe to run again: products are only seeded into an empty table.
- `create-admin` creates (or promotes) an admin. Add `--role staff` to create a staff account instead.

## 5. Run

### Development (two terminals)

```bash
npm run dev:api     # API on http://localhost:4000 (restarts on change)
npm run dev:web     # website on http://localhost:5173 (proxies /api to the API)
```

Open http://localhost:5173, and http://localhost:5173/admin for the admin area.

### Production (one server)

```bash
npm run build       # builds frontend/dist
# set NODE_ENV=production in backend/.env, then:
npm start           # serves the API and the built site on PORT (default 4000)
```

Put the server behind HTTPS (for example nginx, Caddy, or a platform such as Render or Railway). In production:
- set `NODE_ENV=production`, `COOKIE_SECURE=true`, `CORS_ORIGINS=https://your-domain`, and `TRUST_PROXY=true` if you're behind a proxy
- make sure `backend/uploads/` is on persistent storage (product images live there)
- back up the MySQL database regularly

## 6. M-Pesa (Daraja STK Push)

### Local testing without credentials

With `MPESA_SIMULATE=true` (ignored when `NODE_ENV=production`), choosing M-Pesa at checkout creates a **simulated** STK request. The payment screen then shows **Simulate success** and **Simulate failure** buttons. No real money or phone is involved.

### Sandbox, then live

1. Create an app at https://developer.safaricom.co.ke and enable **M-Pesa Express**.
2. In `backend/.env`, set:
   ```
   MPESA_ENV=sandbox
   MPESA_CONSUMER_KEY=...
   MPESA_CONSUMER_SECRET=...
   MPESA_SHORTCODE=174379            # sandbox test shortcode
   MPESA_PASSKEY=...                  # sandbox passkey from the Daraja portal
   MPESA_TRANSACTION_TYPE=CustomerPayBillOnline
   MPESA_CALLBACK_BASE_URL=https://your-public-url
   MPESA_CALLBACK_TOKEN=<long random string>
   MPESA_SIMULATE=false
   ```
3. `MPESA_CALLBACK_BASE_URL` must be reachable by Safaricom over HTTPS. For local testing, use a tunnel (for example `cloudflared tunnel --url http://localhost:4000` or ngrok) and paste its URL. The callback path is `/api/payments/mpesa/callback/<MPESA_CALLBACK_TOKEN>`.
4. Restart the API. The startup log shows `M-Pesa: sandbox mode`.
5. For live payments, use your production credentials, your own Paybill or Till, `MPESA_ENV=production`, and `CustomerBuyGoodsOnline` if you use a Till number.

**How payments are verified.** Daraja does not sign its callbacks, so the API never trusts a callback by itself. A callback is accepted only when:
- the secret token in the URL matches
- it refers to a CheckoutRequestID this server created
- the amount is not less than the order total
- a server-side **STK Query** to Daraja confirms the result

Updates are idempotent, so duplicate callbacks do nothing. If the callback never arrives, the order page polls, and the API asks Daraja directly with STK Query.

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
| Unit | Daraja timestamp, callback parsing, callback token check, phone normalisation | `npm run test:unit` (no server needed) |
| API end-to-end (`backend/tests/`) | catalogue, auth, access control, addresses and wishlist, cash-on-delivery and simulated M-Pesa orders, callback rejection, stock handling, admin workflow, unique slugs and SKUs, reports, audit log | `npm test` |
| Browser end-to-end (`e2e/ui-flow.mjs`) | a real browser at phone and desktop sizes: search, add to bag, register, add an address, checkout, simulated M-Pesa payment, receipt, wishlist, order history, admin order processing and tracking, product creation and stock adjustment, every admin section; fails on any browser console error | `npm run test:ui` (uses your installed Microsoft Edge; set `BROWSER_CHANNEL=chrome` for Chrome) |

**Run the end-to-end suites only against a test database**, because they create users, orders and products. Start the API with `MPESA_SIMULATE=true` against a seeded test database, then:

```bash
# bash
API_URL=http://localhost:4000 BASE_URL=http://localhost:4000 ADMIN_EMAIL=... ADMIN_PASSWORD=... MPESA_CALLBACK_TOKEN=... npm test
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
    services/     orders (pricing, stock), mpesa (Daraja)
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
