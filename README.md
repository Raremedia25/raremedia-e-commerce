# RAREMEDIA E-COMMERCE

A single-store online shop built with React, TypeScript, Vite, Tailwind CSS and Supabase.

## Project layout

```text
frontend/   the website customers and admins use (React + Vite)
backend/    the database: Supabase migrations, seed data, database tests
```

There is no separate server program. The backend is a Supabase project (PostgreSQL, authentication and file storage). Everything that must be trusted — prices, stock, orders, permissions — runs inside the database, defined by the files in `backend/supabase/`.

```text
frontend/
  src/
    components/     header, footer, product card, image carousel, chat, MoMo payment, forms
    context/        authentication; cart, language and currency; notifications
    data/           categories, starter products, promotions, demo catalogue, contact details
    i18n/           English and Kinyarwanda text
    lib/            Supabase client, catalogue, checkout, payments, chat, admin
    pages/          storefront, cart, checkout, account, sign-in, orders, admin
  tests/e2e/        browser tests and a local stand-in for Supabase
  .env              Supabase address and public key (not committed)
backend/
  supabase/
    migrations/     database schema, functions and security rules, in order
    seed.sql        8 sample products
    seed_products.sql   180 starter products (generated)
    setup_all.sql   everything above in one file, for a new project (generated)
  scripts/          generators for the two generated SQL files
  tests/db/         database tests
```

## What is included

- **Storefront:** homepage with an auto-advancing banner, 18 categories with pictures, trending products, special offers, best sellers; catalogue with search, filters and sorting; product pages with a self-advancing image gallery.
- **Customers:** registration, sign-in, password recovery, profile, saved addresses, saved cart, order history.
- **Checkout:** guest or signed-in, Rwanda and international addresses, delivery methods, server-calculated prices, order confirmation, guest order tracking.
- **Payments:** Cash on Delivery, and MTN MoMo with proof of payment.
- **Chat:** customers chat with the store; an automatic assistant answers while no admin is replying.
- **Product options:** size, storage, weight, colour... chosen by the customer, with their own price differences.
- **Bag panel:** on wide screens the bag stays visible on the right while the customer browses.
- **Receipt:** once the store records a payment, the customer sees a receipt on the order page and can print or save it.
- **Ratings:** after an order, a payment proof, a chat or tracking (or two minutes of browsing), the visitor is asked for 1–5 stars and a comment.
- **Admin (`/admin`):** orders, chat, products (with cost price), promotions, reports, delivery fees and store settings.
- **Reports (`/admin/reports`):** total sales, profit, money received, items sold by product, orders, registered customers, site visits and ratings, for today, 7 days, 30 days, all time or chosen dates.
- English and Kinyarwanda; RWF and USD display.
- Demo catalogue when Supabase is not configured. Accounts, checkout, chat and admin are switched off in that mode and say so.

## Run the website

```bash
cd frontend
npm install
npm run dev
```

Open the address Vite prints, normally `http://localhost:5173`.

### Environment variables (`frontend/.env`)

| Variable | Required | Purpose |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | for everything except browsing | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | for everything except browsing | Supabase anon / publishable key |
| `VITE_RWF_PER_USD` | no | Fallback exchange rate when Supabase is not connected (default 1400) |

Copy `frontend/.env.example` to `frontend/.env` and fill it in. Only the anon/publishable key belongs here. Never put a `service_role` / secret key or a payment provider secret in a `VITE_*` variable: everything in `VITE_*` is shipped to the browser.

## Online site (GitHub Pages)

The shop is hosted at **https://raremedia25.github.io/raremedia-e-commerce/** from the `gh-pages` branch of this repository.

To put a new version online after changing the site:

```bash
cd frontend
npm run deploy
```

This builds the site with `frontend/.env` and replaces the `gh-pages` branch. GitHub shows the new version after a minute or two. Database changes are separate: run new migration files in the Supabase SQL Editor.

In Supabase → Authentication → URL Configuration, the Site URL must be the address above and Redirect URLs must include `https://raremedia25.github.io/raremedia-e-commerce/**`, or the links in confirmation and password emails will not open the site.

## Set up the database

**New Supabase project:** paste the whole of `backend/supabase/setup_all.sql` into the SQL Editor and run it once.

**Existing project:** run only the migrations it does not have yet, in order:

| File in `backend/supabase/migrations/` | Adds |
| --- | --- |
| `0001_initial_schema.sql` | Catalogue, promotions, profiles, settings |
| `0002_customer_checkout.sql` | Addresses, carts, orders, payments, delivery methods, checkout functions |
| `0003_admin.sql` | Audit trail and guards for admin changes |
| `0004_storefront.sql` | Best-sellers ranking |
| `0005_categories.sql` | The 18 store categories |
| `0006_visitor_catalogue_access.sql` | Lets visitors read the catalogue on projects with strict function permissions |
| `0007_momo_proofs_and_chat.sql` | MoMo payment details, proof of payment, chat and the automatic assistant |
| `0008_category_images.sql` | A picture for each category (optional: the website has the same pictures built in) |
| `0009_product_options.sql` | Product options (size, storage, weight...) in the catalogue, cart, checkout and orders |
| `0010_product_options_data.sql` | Options, names and descriptions for the starter products |
| `0011_receipt.sql` | Payment date on the customer's order, for the receipt |
| `0012_reports_and_ratings.sql` | Cost prices, visit counting, ratings and the admin report |

Then in the Supabase dashboard:

1. **Authentication → URL Configuration:** set Site URL to the site's address and add `<address>/**` to Redirect URLs (for local work: `http://localhost:5180` and `http://localhost:5180/**`). Confirmation and password-reset emails link there.
2. **Authentication → Providers → Email:** set the minimum password length to 8.
3. **Make an admin:** register on the site, confirm the email, then run

   ```sql
   update public.profiles set role = 'admin'
   where id = (select id from auth.users where email = 'you@example.com');
   ```

## How it works

### Orders

The browser sends only product ids, quantities, the customer's details and the chosen delivery method, payment method and display currency. The database function `create_order` then, in one transaction, locks the products, checks stock, reads each price and applies the best valid promotion, reads the delivery fee, checks the payment method is switched on, and writes the order with an unchangeable price snapshot. Prices and totals sent by a browser are ignored. A repeated submission (double click, retry, reload) returns the order already created.

Amounts are stored in RWF. The order records the currency the customer chose and the exchange rate at that moment.

Statuses: `pending`, `confirmed`, `processing`, `shipped`, `delivered`, `cancelled`. Cancelling returns the stock and closes an unpaid payment; a cancelled order cannot be reopened.

### Payments

| Method | How it works |
| --- | --- |
| Cash on Delivery | Order is placed unpaid. An admin clicks **Record payment received** when the cash is collected. |
| MTN MoMo | The order page shows the store's MoMo number and MoMo Pay code. The customer pays, then uploads a screenshot (or sends it on WhatsApp). An admin checks the money arrived and clicks **Record payment received**. |
| Card / online gateway | Not integrated. Its switch stays off. |

Uploading a proof never marks an order as paid; only an admin does. Screenshots are stored privately: anyone can upload one, only admins can open them. The MoMo number, names, code and WhatsApp number are edited in **Admin → Delivery & settings**.

### Chat

Customers open the chat from the button at the bottom right, the top bar, the phone menu or the footer. Guests are recognised by a secret kept in their browser, so they see their conversation again when they return and nobody else can read it. Admins answer in **Admin → Chat**.

The automatic assistant replies when no admin has answered in that conversation for five minutes. It follows fixed rules and answers from live data: how to pay, delivery fees, and the status of the customer's own order when they send its number. For anything else it says the team will reply. It is not an AI model. It can be switched off in the admin settings.

### Carts and guest tracking

Guests keep their cart in the browser. When a customer signs in, it is merged with the cart saved in their account. Guests track an order at `/track` with the order number and the phone or email used at checkout; the result never includes contact details or the street-level address.

### Reports, profit, visits and ratings

- **Profit** = product sales minus cost price. Enter each product's cost price in Admin → Products. Sold items without a cost price are left out of the profit, and the report says how many. The cost used is the one saved now, not the one at the time of the sale.
- **Sales** count every order that is not cancelled. "Money received" is the part recorded as paid.
- **Visits** are counted once per browser per day, using a random id kept in the browser. No personal data is stored.
- **Ratings** are limited to five a day per browser. Only admins can read them.
- Cost prices, visits and ratings cannot be read by customers or visitors; the report function refuses anyone who is not an admin.

### Screenshots

The `images/` folder holds pictures of the site. To take them again while the site is running: `cd frontend && node tests/e2e/take-screenshots.mjs`.

### Products, categories and images

- The 18 categories are defined in `frontend/src/data/categories.ts` (Kinyarwanda names, icons, pictures) and installed by migration `0005`.
- `frontend/src/data/products.json` is the list of 180 starter products. `cd backend && npm run seed:build` regenerates `backend/supabase/seed_products.sql` from it. The same list feeds the demo catalogue.
- The seed only adds products that are missing. It never changes or deletes existing data.
- Product photos are public-domain images found through Openverse and hosted by their original sites, which can be slow or refuse requests. For production, use your own photos.

## Security

- Row Level Security is on for every table.
- Visitors can read the catalogue, delivery methods and public settings, and nothing else.
- Customers can read and manage only their own profile, addresses, cart, orders and conversation.
- Orders, payments, stock, chat messages and payment proofs are written only by database functions.
- The admin screens only decide what to show. What an admin may do is enforced by the database, which checks the signed-in user's role.
- Every order status and payment change is logged with the admin who made it.

## Tests

```bash
cd backend
npm run test:db          # 49 database tests: checkout, orders, options, payments, chat, report, ratings, permissions
npm run test:products    # product seed: counts, uniqueness, promotions, safe to re-run

cd ../frontend
npm run typecheck
npm run build
npm run test:e2e         # 58 browser steps: storefront, checkout, MoMo, chat, accounts, admin, phones
npm run test:catalogue   # all categories, pictures, search, promotions and cart
```

The browser tests need Playwright's Chromium (`npx playwright install chromium`).

The database tests run the real migration files in an in-process PostgreSQL (PGlite), calling it the way Supabase does and using the strict permission defaults of newer Supabase projects. The browser tests use `frontend/tests/e2e/local-supabase.mjs`, a local stand-in for the Supabase API backed by the same in-process database. It is for tests only; never deploy it.

## Design system

Colours, fonts, shadows and radii are defined in `frontend/tailwind.config.js`; shared building blocks (buttons, form fields, panels, product cards) are in `frontend/src/styles.css`.

| Token | Value | Use |
| --- | --- | --- |
| `ink` | `#101B35` | Deep navy: headings, text, dark surfaces |
| `brand-600` | `#2563EB` | Royal blue: primary actions and links |
| `accent-500` | `#F59E0B` | Amber: highlights |
| `canvas` | `#F7F8FC` | Soft background |
| `muted` | `#64748B` | Secondary text |
| `sale` | `#E83D55` | Sale prices and discount badges |
| `success` | `#16A34A` | Savings and in-stock messages |

Headings use Manrope; body text uses DM Sans.

## Not built yet

- Card / online gateway payments.
- Uploading product photos from the admin (products take image URLs).
- Separate staff roles (all admins have full access).
- AI-powered chat answers.
- Deployment to a public address.
