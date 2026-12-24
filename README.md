# Showroom

Storefront and admin panel for tiles, marble, bathware and plumbing.

| Folder | What it is |
| --- | --- |
| `apps/web` | React 19, Vite, Tailwind. Shop at `/`, admin at `/admin` |
| `apps/api` | Express 5, PostgreSQL, Drizzle. REST at `/api/v1` |
| `packages/shared` | Pricing, units, tile calculator, permissions, statuses |
| `e2e` | Playwright flows, and a check of every main screen at 320 to 1440px |

## Run it locally

Needs Node 22 or newer and PostgreSQL.

1. `npm install`
2. `createdb showroom_dev`
3. Copy `apps/api/.env.example` to `apps/api/.env`. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` (10 characters or more).
4. `npm run db:migrate`
5. `npm run db:seed` for the demo catalogue. It adds no fake orders, customers or reviews.
6. `npm run dev`, then open http://localhost:5173

## Cloudinary

Images live in Cloudinary. Uploads go through the API, so the secret never reaches a browser, and nothing is written to the server's disk.

1. Copy the cloud name, API key and API secret from https://console.cloudinary.com/settings/api-keys into `apps/api/.env`.
2. Restart the API. Uploads in **Admin > Media** now work.
3. Run `npm run media:import -w @showroom/api` to move the demo images into your account.

The demo room photos come from Unsplash. The stone and tile swatches are generated. Replace both with photos of your own stock before launch.

## Editing the website

A super admin changes the shop's content in **Admin > Edit website** (`/admin/website`):

- **Homepage**: announcement, headline, photo, buttons, and every section. Sections can be added, reordered, hidden or deleted.
- **Pages**: headings, product page wording, About, Privacy, Terms, and questions and answers.
- **Menu, footer and logo**.

Business name, phone, address and hours are in **Admin > Settings**. Photos used on the website cannot be deleted from Media.

## Admin tools

- **Find anything** (Ctrl K or ⌘ K) searches products, SKUs, slabs, suppliers, purchases, enquiries and pages. Results follow each person's permissions.
- **Products**: select several to change status, category, price, discount, featured or new arrival. Price changes include slabs in stock, and the old prices are kept in the audit log. **Duplicate** makes a hidden draft.
- **Spreadsheet**: download the catalogue as CSV, edit Price, Discount % or Reorder at, and upload it. Every change is shown before anything is saved.
- **Dashboard**: product page views, most viewed products, website searches, and products or slabs missing photos and descriptions. Views and searches are stored as daily totals with no visitor details. Staff visits are not counted, and searches containing an email address or phone number are not stored.
- **Enquiries**: search, filter, staff notes and WhatsApp replies.

## Stock maintenance

- **Stock categories**: every category with its photo, value, low and out counts. Add your own with a photo; totals include the categories inside.
- **Add stock item**: photos, category (new ones on the spot), price, reorder level, and opening stock with cost and rack per godown, saved together or not at all. It stays a hidden draft unless you tick "Show on the website now".
- **Stock counts**: one open count per godown, for everything or one category. Figures save as they are typed. Applying corrects only the difference seen at the moment of counting, so sales made meanwhile are not disturbed. Entering counts needs "Record stock"; applying needs "Adjust and reconcile stock". Numbered slabs are not counted here.
- **Photos on movements**: stock in, damage and corrections can carry a photo, kept with the history.

## Animation, scrolling and corners

Public website only; the admin keeps plain text and native scrolling.

- `apps/web/src/components/motion.tsx` has the effects: `AnimatedText` (`chars`, `lines`, `blur`), `ScrollReveal`, `Stagger`, `CardPhoto`, `Drift`. They are our own components in the style of React Bits, built on GSAP SplitText and ScrollTrigger.
- `apps/web/src/lib/engine.ts` holds GSAP and Lenis in a separate file that loads after the first paint. If it is slow or fails, the text simply appears.
- Cards: photos unveil row by row as they are reached. With a mouse the photo leans towards the pointer with a soft light; on touch it presses in slightly.
- Lenis eases the mouse wheel. Touch, keyboard and dialogs scroll natively.
- Visitors who ask for reduced motion get no animation and never download the engine.
- Link underlines (`.ln` in `apps/web/src/styles.css`) are adapted from [Skiper UI](https://skiper-ui.com), skiper40, free version, attribution required.
- Corner sizes are the `--radius-*` values in `apps/web/src/styles.css`. Change them there to change the whole site.

## Godowns, stock, sales and purchases

Everything here is for staff and works while the public shop is view-only.

| Job | Where | What happens to stock |
| --- | --- | --- |
| Add godowns, see what each holds | Stock > Godowns | Nothing |
| See one product in every godown, with its history | Stock > Inventory, then the product | Stock in, damage, count and transfer start here |
| Move stock between godowns | Stock > Transfers | Leaves one and enters the other together. A challan PDF is made |
| Record a sale | Sell > Sales > New sale | Leaves the chosen godown when saved. A bill PDF is made |
| Take goods back or cancel a bill | On the sale | Good stock returns to a godown, broken stock is counted as damaged |
| Record a purchase that has arrived | Buy > Purchases > Record purchase | Enters the godown and updates average cost and the supplier balance |
| Order now, receive later | Buy > Purchases > Order from supplier | Enters when goods are received |

- Bill numbers run without gaps from April to March (`INV-26-27-0001`). A cancelled bill keeps its number.
- With a GSTIN in Settings, the bill is a GST tax invoice: HSN codes, taxable value, CGST and SGST or IGST, place of supply and the total in words. Without one it is a plain bill. Goods all at 0% go on a bill of supply.
- The place of supply follows the customer's GSTIN, then the shop's state, and can be changed on the sale. Another state means IGST.
- HSN codes come from the product. The code on the day is kept with the bill; if it was missing, adding it to the product fills it in.
- Goods returned get a credit note PDF. It counts in the month it was made.
- Reports has **GST: invoices and credit notes** and **GST: by HSN code** for the accountant, with CSV download. They cover counter sales, not online orders.
- Not covered: composition scheme bills, GST on delivery charges, e-invoice (IRN) and e-way bills. Ask your accountant whether you need them, and have them check the first invoice.
- Payments and refunds are records only. No money is moved.
- A sale dated in the past still takes stock now, because stock history cannot be rewritten.
- Cost and profit are shown only to roles that can view reports.
- Reports has a sales register, purchase register, profit by product, and stock in and out by godown, all with CSV download.

## Bakaya (money customers owe)

- **Admin > Bakaya** keeps one khata per customer, matched by mobile number. Bills, old balances, returns and payments all count.
- A payment clears the oldest balance first. A refund owed to the customer is set against their other bills. Part can be written off by roles that confirm payments.
- A bounced cheque or wrong entry is cancelled with a reason; the receipt stays on record.
- **Send reminders** goes through overdue customers one by one. It opens WhatsApp with the message ready, and staff press send there. The khata records that WhatsApp was opened, not that the message was delivered.
- **Paid history** lists customers who have paid in full, with what they paid and when. A settled khata can be deleted: it moves to **Deleted**, keeps every bill and receipt, and can be restored. One that still has money in it cannot be deleted, and a new bill brings a deleted one back.
- Message wording (Hinglish, Hindi, English), UPI ID and days to pay are in Settings.
- Online orders are not part of Bakaya.

## Mistri contacts

**Admin > Mistri contacts** lists tile and marble mistris, masons, plumbers and others with their mobile number, area, charges and notes. Staff can search, filter by work, call or open WhatsApp. One person is saved once per mobile number. The list is never shown on the website. It follows the customer permissions, so Roles decides who can see and change it.

## Passwords

- Staff change their own password in **Admin > My account**. A Super Admin can set a new one for other staff in **Staff**.
- A Super Admin makes a one-time recovery code in **My account** and keeps it on paper. **Forgot your password?** on the sign in page asks for the email, the GST number and that code. The GST number is printed on every bill, so it is never enough alone.
- If the code is lost too, whoever runs the server sets `ADMIN_EMAIL` and `ADMIN_PASSWORD` and runs `npm run admin:password -w @showroom/api` (`node dist/scripts/reset-password.js` in the built image).

## Google search and reviews

- The API writes the title, description and structured data of each page (`modules/seo`). `apps/web/edge/worker.js` puts them into the HTML on Cloudflare, and unknown pages answer 404.
- The live rating needs `GOOGLE_PLACES_API_KEY` with Places API (New) enabled, then **Settings > Find my shop on Google**. Without it the homepage links to the listing and shows no numbers. Google does not allow reviews to be stored, so each view asks Google, up to `GOOGLE_DAILY_LIMIT` a day.
- After launch, add the site to Google Search Console, paste its code in Settings and submit `/sitemap.xml`.

## View-only shop

The shop starts view-only: visitors see products, prices and stock, and the API refuses carts, orders, quotations and customer sign-up. The **Super admin** button at the bottom of the website opens the staff sign-in (`/admin` does the same); after signing in, staff also get an **Admin panel** link in the header and menu. To take orders online, turn off **Admin > Settings > View only**.

## Tests

- `npm run typecheck`
- `npm test`: pricing and API, including simultaneous buyers. Uses databases named `showroom_*_test`.
- `npm run test:e2e`: browser flows and screen sizes against a production build. It drops and recreates `showroom_e2e_test`.

## Deploy

**Free: Render, Neon and Cloudflare Pages.** Follow [DEPLOY.md](DEPLOY.md). The worker relays `/api` to Render (`API_ORIGIN`), so one `pages.dev` address is enough. `EDGE_SECRET` lets the API trust the visitor address that the worker passes on.

**API on a VPS.** Build with `docker build -f apps/api/Dockerfile -t showroom-api .` and run it behind an HTTPS proxy with the variables in `.env.example` and `NODE_ENV=production`. Migrations run at start. Create the first administrator once with `node apps/api/dist/scripts/create-admin.js`, with `ADMIN_EMAIL` and `ADMIN_PASSWORD` set, then remove both.

**Web on Cloudflare Pages.** Build command `npm run build -w @showroom/web`, output `apps/web/dist`. Set `VITE_API_URL` and `VITE_SITE_URL`. Set `VITE_API_URL` for the runtime as well: the build also writes `_worker.js`, which reads it.

Put both on one domain, such as `www.example.com` and `api.example.com`; the session cookie does not work across unrelated domains. On the API set `WEB_ORIGINS` and `PUBLIC_WEB_URL` to the shop address, `COOKIE_DOMAIN=.example.com`, and `TRUST_PROXY` to the number of proxies in front of it. Back up PostgreSQL daily.

## Not included

- **Online card payment.** Cash on delivery and staff-confirmed bank transfer or UPI work. For a gateway, implement the adapter in `apps/api/src/integrations/payments.ts`; an order is only marked paid by the gateway's signed webhook.
- **Outgoing email.** There is no emailed password reset or order confirmation. Staff can reset staff passwords.
