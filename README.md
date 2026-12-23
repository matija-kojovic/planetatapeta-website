# PLANETATAPETA

Web shop for PLANETATAPETA (Belgrade): made-to-measure photo wallpaper, wall stickers, canvas and plexiglass prints, and custom printed stickers. Customers choose a design, enter dimensions, see the price and send an order. There is no online payment: the business contacts the customer to confirm each order.

Customer-facing copy is in Serbian (Latin script). Code and documentation are in English.

## Stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router), React 19 |
| Styling | Tailwind CSS v4 + design tokens and component classes in `app/globals.css` |
| Fonts | EB Garamond (display) and Schibsted Grotesk (UI), self-hosted with `next/font` |
| E-mail | `nodemailer` over Gmail SMTP |
| Storage | Supabase: Postgres for the catalogue, prices, texts, products and orders; Storage for uploaded images. Without Supabase, JSON files in `data/` (see [Data](#data)) |
| Tests | Node's built-in test runner (`node --test`) |

Requires Node.js 20.9 or newer.

## Setup

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3000
```

The shop works without any environment variables. The admin stays locked until `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are set, and e-mails are skipped until `EMAIL_USER` and `EMAIL_PASS` are set.

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `EMAIL_USER`, `EMAIL_PASS` | for e-mail | Gmail address and [app password](https://support.google.com/accounts/answer/185833) for order and contact e-mails. |
| `ORDER_NOTIFY_EMAIL` | no | Inbox for order and contact notifications. Defaults to `planetatapeta20@gmail.com`. |
| `NEXT_PUBLIC_SITE_URL` | in production | Public origin for canonical URLs, `sitemap.xml`, `robots.txt` and JSON-LD. Defaults to the Vercel production domain, or `http://localhost:3000` outside Vercel. |
| `SUPABASE_URL` | in production | `https://krpzvqwwujuwxilnland.supabase.co`. Without it the site uses the JSON files in `data/`. |
| `SUPABASE_PUBLISHABLE_KEY` | in production | Publishable key (`sb_publishable_…`); reads the public catalogue, prices and texts, and signs admins in. |
| `SUPABASE_SECRET_KEY` | in production | Secret key (`sb_secret_…`); admin edits, orders and uploads. Server only. |
| `CRON_SECRET` | in production | Random string for `/api/cron/keepalive` (Vercel Cron, daily), which keeps the free Supabase project from pausing. |

`.env*` files are git-ignored, except `.env.example`, which must never contain real values.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server with hot reload. |
| `npm test` | Unit tests for pricing, option validation, admin auth, CSRF guard, form validation and HTML escaping. |
| `npm run lint` | ESLint (`eslint-config-next`). |
| `npm run build` | Production build. Category, collection and design pages are statically generated. |
| `npm start` | Serves the production build (run `npm run build` first). |
| `npm run seed:orders` | Adds clearly fake test orders to the git-ignored `data/database/orders.json`, so the admin can be tried with data (`-- 20` for more). Refuses to run in production. |
| `npm run catalog` | Regenerates `data/designs.json` from the image folders in `public/` (uses `sharp`, installed with Next.js). Run it after adding or removing design images, and commit the result. |

## How the code is organised

```
app/
  (shop)/              Storefront: home, categories, collections, design pages, cart, checkout, contact
  admin/               Admin: login, dashboard, orders, products and prices, site content
  api/                 Orders, order quotes, products, content, uploads, contact, admin login/logout
  uploads/[file]/      Serves images uploaded in the admin
  sitemap.js, robots.js
components/
  shop/                Header, footer, cards, design page, cart, checkout, contact form
  configurators/       Price configurators for each product type
  admin/               Admin navigation, tables and forms
lib/
  pricing.js           The only source of prices and option rules, shared by browser and server
  catalog.js           Categories (in code), collections and designs (from the store)
  store.js             Loads the data snapshot from Supabase or data/ (cached, tag "store") and revalidates after admin edits
  supabase.js          Supabase clients (publishable key for reads, secret key for writes)
  designs-admin.js     Admin writes for collections and designs, image upload to Storage
  images.js            Image checks and conversion (sharp), single-colour sticker detection
  orders.js            Builds and prices order items on the server
  order-summary.js     Sticker installation (one fee per order) and the price summary
  db.js                Texts, prices, products and orders: Supabase, or JSON files with atomic writes
  auth.js              Admin login with Supabase Auth: session cookies, admin role check, same-origin check
  validation.js        Customer, contact, content and product validation
  security.js, mail.js, format.js, site.js, faq.js, uploads.js
supabase/migrations/   Database schema, row level security and the Storage bucket
data/
  designs.json         Generated design catalog (do not edit by hand); fallback when Supabase is not configured or unreachable
  database/            content.json, products.json; orders.json is created on the first order and git-ignored
proxy.js               Sends signed-out /admin requests to the login page
next.config.mjs        Security headers, CSP, redirects from the old URLs
```

### Prices

`lib/pricing.js` defines the products, options, size limits and **default** prices. The configurators use it to show prices, and the order API uses it to recalculate every line on the server; prices sent by the browser are ignored.

Prices can be changed in the admin under **Proizvodi i cene** (every amount listed in `PRICE_FIELDS`). Only amounts that differ from the defaults are stored (Supabase `settings`, key `prices`; without Supabase `data/database/prices.json`). The server applies them before rendering or pricing an order (`syncStore()` in `lib/store.js`), and `<PricingSync>` in the root layout applies the same amounts in the browser, so the configurators, cart and server always agree. Saving revalidates the static pages. Orders already received keep the prices they were placed with. If a price or a chosen service changes while checkout is open, the order API answers 409 with the new calculation and saves nothing until the customer confirms it. Products, options and size limits are not editable; change those in `lib/pricing.js` and run `npm test`.

**Installation.** Wallpaper installation is part of each wallpaper's price. Sticker installation is a separate service of the whole order (`services` in the order record): one fee per visit for all stickers (designs, and fixed-price products in the sticker category), not multiplied by items or quantity and not reduced by wallpaper installation. Outside Belgrade, travel costs are agreed later and are never part of the total. Orders saved without `services` are shown with their saved total.

Some limits did not exist on the original site and are marked `ASSUMPTION` in `lib/pricing.js` (size limits, the custom sticker quantity range, and the provisional sticker printing rate of 0,35 RSD/cm²). They need confirmation from the business.

### Admin

`/admin` (login with a Supabase Auth account that has the admin role, see below):

- **Pregled**: order counts and the latest orders.
- **Porudžbine**: search, filter, status changes, order details and CSV export.
- **Proizvodi i cene**: add, edit and delete fixed-price products (shown on their category page and at `/product/{id}`), edit the prices of the made-to-measure products, and see the size and quantity limits (read-only).
- **Sadržaj sajta**: homepage headline, announcement bar, contact details and SEO title and description.

#### Admin accounts

Accounts live in Supabase Auth; an account without the admin role cannot sign in here.

1. Supabase dashboard → Authentication → Sign In / Providers: turn off **Allow new users to sign up**.
2. Authentication → Users → **Add user** → **Create new user**, with **Auto Confirm User** on.
3. SQL Editor: give that account the role (takes effect immediately):

```sql
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role": "admin"}'::jsonb
where email = 'ime@primer.rs';
```

To take access away, delete the user, or remove the role with `raw_app_meta_data - 'role'`.

Security: the session cookies are HttpOnly, SameSite=Strict and Secure in production, and expire 8 hours after the last sign-in or token refresh. Every check asks Supabase for the user, so a removed role or account loses access at once. Login is rate-limited. Every admin page checks the session on the server, and every admin API handler checks the session and, for writes, that the request comes from the site's own origin. Uploads accept only JPG, PNG and WebP up to 5 MB, detected from the file contents.

## Testing

```bash
npm test
npm run lint
npm run build
```

To try the admin locally, set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in `.env.local` and sign in with an admin account. With `SUPABASE_SECRET_KEY` set, local edits and orders go to the **real** database. Without it, orders placed locally are written to `data/database/orders.json` (git-ignored). Do not place test orders on the production site.

Admin edits locally change `data/database/content.json` and `data/database/products.json`, which are committed. Revert them with `git checkout -- data/database` if they were only a test.

## Deployment

The site is hosted on Vercel. `vercel.json` pins functions to the `dub1` (Dublin) region, next to the Supabase project (`eu-west-1`, Ireland), and runs `/api/cron/keepalive` once a day. Set the environment variables above in the Vercel project settings before deploying.

## Data

With `SUPABASE_URL` set, the catalogue (collections and designs), texts, prices, fixed-price products and orders live in Supabase (schema in `supabase/migrations/`). Pages call `syncStore()` (`lib/store.js`), which loads one cached snapshot; every admin edit expires it and revalidates the pages, so changes show on the next visit. Orders are priced from fresh data.

- **Security**: the public tables (`settings`, `collections`, `designs`, `products`) can be read with the publishable key; `orders` has no public access at all. Every write goes through the Next.js server with the secret key, after the admin session check.
- **Designs** are managed in the admin under **Dizajni**: upload (shrunk in the browser, converted to WebP on the server, stored in the `images` bucket), rename, move to another collection, reorder, mark as featured on the homepage, mark stickers as "boja po izboru", delete. Collections can be added, renamed and deleted when empty. A design's id never changes, so orders and saved carts keep working after a move or rename. The designs that came with the repository keep their images in `public/`.
- **Fallback**: if Supabase cannot be reached (for example a paused free project), the shop serves the JSON files in `data/` and the admin shows that edits are not possible.
- **Without Supabase** (local development): everything is read from and written to `data/`, as before. `npm run catalog` rebuilds `data/designs.json` from the image folders; it does not touch Supabase.

### Deployment limitations

These are known and need a decision before or soon after the next production deploy:

- **Supabase free plan**: the project pauses after a week without database activity; the daily cron prevents that. There are no automatic backups on the free plan, so export the orders from time to time (Supabase dashboard → Table Editor → orders → Export).
- **Orders**: an order is accepted if it was saved **or** the notification e-mail was sent. If both fail, the customer is asked to call or e-mail instead. The customer gets a confirmation e-mail when e-mail is configured.
- **Customer file upload** is not built, because it needs object storage. Customers send design files by e-mail with their order number.
- **Rate limits** are kept in memory per server instance, so they are best-effort on serverless hosting.
- **Legal pages** (privacy policy, terms of sale) show their structure only and are `noindex`. The texts must be written or approved by the business before launch.
- **Design images** are watermarked stock previews. Licensed files or the business's own photos are needed; the watermarks must not be removed or hidden.
- **Domain**: set `NEXT_PUBLIC_SITE_URL` to the production domain so canonical URLs and the sitemap are correct.

### Static preview on GitHub Pages

`npm run pages:preview -- --publish` builds a static copy of the storefront and pushes it to the `gh-pages` branch of the public repository `matija-kojovic/planetatapeta-preview` (a normal push on top of the previous preview), served at https://matija-kojovic.github.io/planetatapeta-preview/. That repository holds only the built site, because GitHub Pages is not available for this private repository on the current plan. It is for looking at the design on a phone: there is no server on Pages, so orders and contact messages are not sent, the admin is left out, and images are served at their original size. The app itself is not changed; the build happens in `.pages-build/` (git-ignored). The preview is public to anyone with the link and every page is marked `noindex`.

### Old URLs

The old `/category/...`, `/product/...`, `/privacy` and `/terms` URLs redirect permanently (308) to the new pages, so existing links and search results keep working.
