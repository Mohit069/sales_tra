# Artizia Sales Studio

Product catalogue, Proforma Invoice and Final Invoice system for the Artizia sales team.

- **Catalogue**: all 38 Artizia surfaces imported from artizia.co.in (5 collections, 111 original photos: full slab, close-up and application). It has search, filters by collection, colour family, finish and thickness, a grid or list view, and full-screen zoom.
- **Proforma Invoice (PI) builder**: pick a client, add surfaces, enter size, thickness, finish, quantity (slabs are converted to sq ft / sq m automatically), rate, discount and GST per line. Totals update live, with CGST + SGST or IGST, charges, advance and amount in words. A preview shows the exact document.
- **One-click conversion**: an approved PI becomes a Final Invoice draft with every detail copied. The PI is kept unchanged and marked *Converted*. The invoice gets its own number when it is issued.
- **PDF**: A4 with automatic pagination, a repeating table header, page numbers, bank details, terms, signature, and an optional *Selected Surfaces* page with slab and close-up photos.
- **Sharing**: download, print, WhatsApp, e-mail, or a secure client link that expires and can be revoked. The client link never shows internal notes.
- **Tracking**: dashboard, status tracking, payments and outstanding amounts, client history with previous prices, 8 reports with CSV export, and global search (Ctrl K).
- **Admin**: product management, website sync, users and roles, settings, and backups.

## Two parts

| Address | Who | Sign-in |
|---|---|---|
| `/` **Client page** | Your clients (share the link on WhatsApp, Instagram, your website, or hand a tablet over in the showroom) | **None** |
| `/staff` **Sales Studio** | Your team: requests, catalogue, Proforma & Final Invoices, clients, reports, settings | Required |

The client page has three tabs. A client can open any tab at any time, in any order:
1. **Choose surfaces**: a list of all surfaces, each with a small photo, name and code. Clicking one shows it large on the right (on a phone it opens full screen), with the full slab, close-up and room photo, zoom, specs and a **Select** button. Surfaces with a live tile-view link also show **Live tile view** / **360° view** buttons and a QR code to scan with a phone.
2. **Your selection**: optional thickness and number of slabs for each chosen surface.
3. **Your details**: name, mobile, city, an optional **reference** (who referred them, project or site), the **salesperson's name and contact number** (remembered on that device for the next client) and an optional message, then **Send my request**. Selecting surfaces is optional. A client can send only their details, and your team helps them choose.

They see a thank-you screen with a request number (ENQ-0001…) and WhatsApp / call buttons, and a **Proforma Request PDF** downloads at once (Download / Print again from the same screen). It lists the client, reference, salesperson and the chosen surfaces, each with a photo and a live-view QR code. No prices or internal data are shown.

**Follow-ups go to the salesperson only.** When a request has a salesperson's name and mobile number, the client's **Chat** button, the thank-you screen (**Message … on WhatsApp**, **Call …**), the page footer and the request PDF all point to that salesperson instead of the company. Each salesperson can share a personal link that fills in their name and number: **Client requests → Salesperson link** (name + mobile → Copy link / Share on WhatsApp). The link looks like `https://your-domain/?sp=Rahul+Verma&spm=98290+11111`, and that device remembers the salesperson afterwards.

Your team sees each request under **Client requests**, with a badge for new ones, its reference and salesperson, and a **PDF** button for the same request PDF. **Create Proforma** creates the client record and a Proforma Invoice with the chosen surfaces already filled in; the reference goes into *Reference / Project*, and the Proforma is assigned to the salesperson when they have a staff account with the same mobile number (or else the same name) (their name and number are kept in the internal notes either way). You add rates and send it.

**Live tile view & QR codes.** Every surface with a tile-view link (the room visualiser, else the 360° view; edit them under Manage Products) gets a QR code: beside its line on Proformas and Invoices (PDF and preview), on the *Selected Surfaces* page, in the catalogue (with **Download QR (PNG)**), and on **Catalogue → QR labels (PDF)**, an A4 sheet of 12 cut-out labels per page to stick on samples and slabs (only the selected surfaces, if any are selected).

The team area stays behind sign-in because it holds every client's details, prices and invoices.

---

## GitHub (code backup and sync)

The code lives at **https://github.com/Mohit069/sales_tra** (branch `main`).

| Command | What it does |
|---|---|
| `npm run pull` | Gets the latest code from GitHub (run `npm install` afterwards if `package.json` changed) |
| `npm run push` | Saves every change and sends it to GitHub |
| `npm run push -- "Added QR labels"` | Same, with your own description |
| `npm run deploy` | Updates the live Hostinger website only (code only; the site's database, photos and settings stay) |

VS Code's **Source Control** panel (Sync button) does the same, except for the live website.

Once the live website is set up in `.env` (`HOSTINGER_SSH`, `HOSTINGER_SITE`; see the top of `scripts/deploy-hostinger.mjs`), `npm run push` also updates the live website straight after GitHub. Before each update it saves the live database as `artizia-private/data/pre-update.db` on the server.

On a new computer: `git clone https://github.com/Mohit069/sales_tra.git`, then `npm install`, then copy `.env.example` to `.env`.

GitHub never receives the database, photos, backups, `.env`, `config.php` or ZIP files (see `.gitignore`). Those stay on the computer and on the server. Back them up with **Settings → Backup**.

## 1. Run it on a computer (local)

Requires **Node.js 22.13 or newer** (24 recommended).

```bash
npm install
cp .env.example .env        # then edit ADMIN_EMAIL / ADMIN_PASSWORD
npm run build
npm start                    # → http://localhost:3001
```

On first start the app:
1. creates the database in `data/`,
2. creates the administrator from `ADMIN_EMAIL` / `ADMIN_PASSWORD` (if no password is set, a random one is printed in the console),
3. imports the Artizia catalogue from the bundled snapshot in `seed/catalogue/`. This works offline.

For development with hot reload: `npm run dev` (web on http://localhost:5173, API on :3001).

## 2. First things to set up (Settings, administrator)

Fields the website does not publish were left **blank on purpose**. Please fill them in before sending documents:

| Where | What |
|---|---|
| Settings → Company | Legal entity name, GSTIN, PAN, authorised signatory, signature/stamp image |
| Settings → Bank details | Account name, bank, account no., IFSC, branch, UPI (optional) |
| Settings → Tax & units | Confirm the GST rates (preset 18 / 5 / 40 / 0 %, default 18 %) and the HSN code with your tax advisor |
| Settings → Documents | Number formats (default `PI/{FY}/{SEQ}` and `INV/{FY}/{SEQ}`), next running numbers if continuing a paper series, validity / due days, default payment & delivery terms, terms & conditions |
| Manage Products | Default prices (optional), availability, any missing colour codes |
| Settings → Users | Add each salesperson (they choose their own password at first sign-in) |

**Catalogue data to check.** These come from the website as published:
- *Milano Grey*, *Beige Romano* and *Jet Black* have no colour code.
- *light slit* is written in lower case and uses code 3140, which is also Heirloom Grey's code.
- *Calacatta Gold*, *Volcanic Ash* and *Heirloom Grey* have no application photo.
- Two products list their grain as "No Graing".
- Colour families (White, Grey, Beige & Cream…) were assigned from the photos and product names. They can be edited per product.

## 3. Daily workflow

1. **Catalogue**: show the client a surface, tap it for the full slab, close-up and specs, then tap **+** to select it.
2. **Create Proforma**: pick or create the client, enter quantities (or number of slabs), rates, discounts and charges.
3. **Preview**, then **Save & open**, then **Share** (WhatsApp / e-mail / link / PDF). The PI is marked *Sent*, and *Viewed* once the client opens the link.
4. When the client approves: **Status → Client approved**, then **Convert to Final Invoice**.
5. Check the invoice, then **Issue invoice**, which assigns the consecutive invoice number.
6. **Record payment** as money arrives. The status moves to *Partially paid* / *Paid*; past the due date it shows *Overdue*.

Rules that protect your records:
- Converted PIs are locked. Use **Duplicate** to make a revision.
- Issued invoices are locked for sales users. An administrator can correct them, and every change is logged.
- Issued invoices are never deleted, only *Cancelled*.

## 4. Deploying online

There are two editions of the server. Both serve the same web app and use the same database.

| Edition | Use it on | Folder |
|---|---|---|
| **PHP** | Shared hosting without Node.js: Hostinger Premium/Business, cPanel hosts | `php/` |
| **Node.js** | A VPS, Docker, Railway / Render / Fly.io | `server/` |

PDFs are drawn **in the browser** with the same template, so they look the same on both editions.

### Option A: Hostinger shared hosting (PHP edition)

**1. Build the upload files** (on your computer):

```bash
npm run build:hostinger
```

This creates two files in `dist/hostinger/`:

- `artizia-hostinger-first-install.zip` contains the app **plus your current data**: the catalogue, photos, settings, users and any client requests or documents. Build it right before you upload, so it carries your latest data.
- `artizia-hostinger-update.zip` contains the app only. Use it for later updates; it never touches the live database, photos or `config.php`.

**2. Prepare the hosting** (hPanel):

1. Choose the domain or subdomain, for example `quote.artizia.co.in`. The app must sit at the **root** of a domain or subdomain, not in a sub-folder.
2. In **Advanced → PHP Configuration**, choose **PHP 8.2 or 8.3**. Under *Extensions*, make sure these are ticked (they usually are): `pdo_sqlite`, `gd`, `zip`, `curl`, `exif`, `mbstring`.
3. In **Security → SSL**, install the free SSL certificate.

**3. Upload:**

1. Open **Files → File Manager → public_html** and delete the default `default.php` / `index.php`.
2. Upload `artizia-hostinger-first-install.zip`, right-click it and choose **Extract** into `public_html`.
3. Check that `index.html`, `.htaccess`, `api/`, `artizia-private/` and `uploads/` are now **directly inside** `public_html`. Then delete the zip.

**4. Check it:**

| Open | You should see |
|---|---|
| `https://your-domain/api/health` | `"ok":true`. Any line with `"ok":false` says what to switch on |
| `https://your-domain/` | The client page |
| `https://your-domain/login` | Staff sign-in, with the **same e-mail and password as on your computer**. The first sign-in takes a few seconds once, while the password is moved to PHP's format |
| `https://your-domain/artizia-private/data/artizia.db` | **Forbidden (403)**. If this downloads a file instead, contact Hostinger support: `.htaccess` rules are not active |

**5. Finish:**

- Edit `public_html/artizia-private/config.php` and set `'public_url' => 'https://your-domain'`, so client share links always use it.
- Open `public_html/.htaccess` and remove the `#` from the two "always use https://" lines.

**Updating later:** run `npm run build:hostinger` again, upload `artizia-hostinger-update.zip` and extract it over `public_html`, replacing the files.

**Backups:**

- The app saves a database snapshot every day in `artizia-private/data/backups`.
- **Settings → Backup & export** downloads a full .zip with the database and every photo.
- Hostinger's own backups include all of it too.

**If photo uploads fail** with "too large", raise `upload_max_filesize` and `post_max_size` in **PHP Configuration → PHP options**, for example to 64M.

**Try the PHP edition on your computer** (needs PHP 8.1+, e.g. from XAMPP): run `npm run build:hostinger`, then `npm run preview:php`, and open http://localhost:8080. It runs on a copy of your data inside `dist/hostinger`, which the next build replaces.

### Option B: Docker, Node.js edition (any VPS: DigitalOcean, Hetzner, AWS Lightsail, Hostinger VPS…)

Everything runs as **one Node.js process** with an SQLite database. It needs **a persistent disk** for `DATA_DIR` (database, photos, backups).

```bash
cp .env.example .env    # set ADMIN_*, PUBLIC_URL=https://sales.artizia.co.in, NODE_ENV=production
docker compose up -d --build
```

Put HTTPS in front of it. For example, with [Caddy](https://caddyserver.com) the whole config is:

```
sales.artizia.co.in {
  reverse_proxy localhost:3001
}
```

### Option C: Railway / Render / Fly.io (Node.js edition)

- Deploy from this folder using the included `Dockerfile`.
- Attach a **volume / persistent disk** mounted at `/data`.
- Set environment variables: `PUBLIC_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `NODE_ENV=production`, `TRUST_PROXY=1`.
- Health check path: `/api/health`.

### Environment variables

| Variable | Purpose |
|---|---|
| `PORT` | Port to listen on (default 3001) |
| `DATA_DIR` | Database, uploads and backups. **Must be persistent** |
| `PUBLIC_URL` | Public address, used in client share links. When it starts with `https://`, the session cookie is HTTPS-only |
| `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` | First administrator (only used when there are no users yet) |
| `TRUST_PROXY` | `1` behind a reverse proxy / PaaS |
| `COOKIE_SECURE` | Force HTTPS-only cookie on (`1`) or off (`0`, e.g. a plain-HTTP office LAN) |
| `BACKUP_KEEP_DAYS` | Daily automatic backups to keep (default 14) |
| `CATALOGUE_SOURCE` | Website to sync products from (default `https://artizia.co.in`) |

## 5. Backups

- **Automatic**: a database snapshot is saved every day to `DATA_DIR/backups` (the last 14 are kept).
- **Manual**: Settings → Backup & export → **Full backup (.zip)** downloads the database plus every image. Store it off the server, e.g. Google Drive.
- **Restore**: stop the app, put `artizia.db` and the `uploads/` folder from the zip into `DATA_DIR`, then start the app.
- **Excel**: every report and every table (documents, lines, payments, clients, products) exports to CSV.

## 6. Catalogue sync

Manage Products → **Sync from website** reads `https://artizia.co.in/api/products` and does the following:
- adds new products and new photos;
- refreshes website fields (name, description, specs) for products whose *Keep in sync* switch is on;
- never touches prices, HSN, availability, colour family, or photos you removed;
- lists products no longer on the website instead of deleting them.

The catalogue lives in this app's own database, so it keeps working if the website changes. To refresh the bundled first-start snapshot, run `npm run fetch-catalogue`.

## 7. Calculations

All amounts are calculated in integer paise by the same code in the browser and the Node server (`shared/calc.ts`), so the screen and the PDF always agree. The PHP edition has a line-by-line port (`php/artizia-private/lib/calc.php`). `npm run test:php` checks that it gives identical results on thousands of random documents.

The order of calculation is:
1. Quantity × rate.
2. Less the line discount (percent or amount).
3. The sum of lines is the **subtotal**.
4. Less the additional discount, spread pro-rata across lines so GST per rate stays correct.
5. Plus taxable charges, giving the **taxable value**.
6. Plus GST per line, giving the **grand total**:
   - CGST = SGST = half the rate when the place of supply is in the supplier's state;
   - otherwise IGST;
   - or none for exports under LUT.
7. Plus non-taxable charges.
8. Plus or minus round-off.
9. Less the advance, giving the **balance**.

Place of supply defaults to the client's state and can be changed per document.

## 8. Tests

```bash
npm test                                   # calculation, GST, words, numbering, GSTIN unit tests
npm run test:php                           # PHP calculations identical to the browser (needs php)
npx tsx tests/e2e-api.ts http://localhost:3001 <admin-email> <admin-password>
```

The end-to-end test runs the whole workflow against a running server, either edition: catalogue, clients, PI, PDF data, share link, conversion, issue, payments, reports, roles and backup. **Run it only on a test database**, because it creates sample records.

## 9. Project structure

```
server/            Node.js edition: Express API (TypeScript)
  routes/          auth, settings, catalogue, clients, documents, insights, backup, enquiries
  services/        documents (workflow, numbering, conversion), catalogue sync, images, settings
php/               PHP edition for shared hosting (same API; no Composer packages needed)
  api/index.php    front controller
  artizia-private/ bootstrap, config.sample.php, lib/ (db, auth, calc, documents…), routes/
  htaccess/        web server rules copied into the package
shared/            code used by both browser and server: calculations, GST states, formatting, document text
  pdf/             react-pdf A4 template (drawn in the browser; also by the Node server)
web/src/           React app (Vite + Tailwind): pages, components, document preview
assets/            fonts (Open Sans with the ₹ sign, OFL licences, see assets/fonts/FONTS.md) and brand logos
seed/catalogue/    bundled Artizia catalogue snapshot (JSON + original photos)
tests/             unit + end-to-end tests
```

## 10. Security

- Passwords are hashed with scrypt (Node edition) or bcrypt (PHP edition). The PHP edition still accepts existing scrypt passwords and upgrades each one to bcrypt at its next sign-in.
- On the PHP hosting, the database, backups and code sit in `artizia-private/`, which `.htaccess` blocks from the web.
- Sessions use random tokens; only their hash is stored. Cookies are httpOnly and SameSite=Lax.
- Sign-in attempts are rate-limited.
- Changes require a custom request header (CSRF guard). Security headers include a strict Content-Security-Policy.
- Admin and sales roles are enforced on the server. New users must replace their temporary password before using the app.
- Image paths on documents are resolved on the server only, so the browser cannot point the PDF at other files.
- Client share links use 192-bit random tokens, expire (30 days by default) and can be revoked. The public view excludes internal notes, payments and activity.
