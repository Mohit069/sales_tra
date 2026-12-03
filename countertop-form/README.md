# Artizia Countertop Studio

Quartz countertop specification and order form for **Artizia — Engineered Quartz Surfaces**.

Clients go through a 9-step wizard: contact details, project, surface, dimensions, cutouts, thickness, edge profile, fabrication, then review and submit. Each submission is validated, stored with a reference number (for example `ART-261102-7K3QF`), and turned into a PDF specification sheet. The Artizia team can then receive it by email, in Google Sheets or a CRM (through a webhook), and in a password-protected admin dashboard.

- **Frontend:** React 19 + TypeScript (Vite). Mobile-first, accessible, saves progress on the device.
- **Look:** white background, neutral greys, black buttons, one typeface: Open Sans (`font-family: openSans, "openSans Fallback", sans-serif`). The same style is used in the admin dashboard, the team email, the PDF specification sheet and the printable A4 form.
- **Backend:** Node.js + Express 5, SQLite (Node's built-in `node:sqlite`), PDFKit, Nodemailer.
- **Shared rules:** the browser and the server use the same validation, unit-conversion and specification code (`shared/`), so what the client sees in the review is exactly what the team receives.

---

## 1. Quick start

Requirements: **Node.js 22.13 or newer** (Node 24 LTS recommended).

```bash
npm install
cp .env.example .env        # optional: add email/admin settings
npm run dev                 # http://localhost:3000 (hot reload)
```

Production build:

```bash
npm run build               # builds dist/client and dist/server
npm start                   # serves everything on PORT (default 3000)
```

If nothing is configured, the form still works fully. Submissions are stored in `data/` and the server prints which integrations are active when it starts:

```
• Database: SQLite at …/data/submissions.db
• Email: NOT configured (missing SMTP_HOST, MAIL_FROM, TEAM_EMAIL) — submissions are stored but no email is sent
• Webhook / Google Sheets: NOT configured (set WEBHOOK_URL)
• Admin dashboard: disabled (set ADMIN_USER and ADMIN_PASSWORD)
```

---

## 2. How submissions reach the Artizia team

```
Client's browser
  │  (one multipart POST: form JSON + attached files)
  ▼
POST /api/submissions
  1. Spam checks: honeypot field, minimum time on form, rate limit per IP
  2. Structural check of the JSON (types, lengths)              → 400 if malformed
  3. Business validation (same rules as the browser)            → 400 with field-level issues
  4. File checks: real content type (magic bytes), size, count  → 413 / 415
  5. Reference number generated, e.g. ART-261102-7K3QF
  6. Files saved to   data/uploads/<reference>/
     Records saved to data/submissions.db
        submissions        (1 row: key fields + full structured record as JSON)
        submission_pieces  (1 row per countertop piece)
        submission_cutouts (1 row per cutout, with size and X/Y position)
        submission_files   (1 row per uploaded file, with SHA-256)
  7. PDF specification sheet → data/pdf/<reference>.pdf
  8. Client sees the confirmation screen with the reference and a PDF download link
  ▼  (after responding — the client never waits for email)
Notifications
  • Email to TEAM_EMAIL with the PDF attached (plus uploads if under the size limit), Reply-To = client
  • Webhook POST (JSON, HMAC-signed) → Google Sheets / CRM / Zapier / Make
  • The outcome of each is recorded per submission: sent / failed (with the error) / not configured
  ▼
Admin dashboard /admin
  • List and search, full specification, file and PDF downloads, JSON export
  • Status (new → reviewed → contacted → quoted → closed)
  • "Resend notifications" button
  • CSV exports: submissions, pieces, cutouts
```

**What has been tested, and what hasn't** (see section 9):

| Channel | Status |
|---|---|
| Database storage, files, PDF, admin, CSV | Implemented and covered by automated tests |
| Email | Implemented and tested against a local SMTP server. **Not yet tested with Artizia's real mail provider**, because no credentials were available. |
| Webhook | Implemented and tested against a local receiver, including signature verification |
| Google Sheets | Apps Script receiver provided (`integrations/google-sheets/Code.gs`). **Not tested against a live Google account.** |

A failed email or webhook never loses a submission. It stays in the database, the failure is shown in the admin dashboard, and it can be resent.

---

## 3. Configuration and credentials

All settings are environment variables (see `.env.example`). Secrets stay on the server and are never sent to the browser.

### Needed to switch on each channel

| To activate | Set | Notes |
|---|---|---|
| **Email notifications** | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, `TEAM_EMAIL` | From your mail provider (Google Workspace app password, Microsoft 365, SendGrid, Mailgun, Amazon SES…). `TEAM_EMAIL` accepts several addresses separated by commas. **No destination address is set by default.** |
| **Admin dashboard** | `ADMIN_USER`, `ADMIN_PASSWORD` (12+ characters) | Uses HTTP Basic Auth, so it must be served over HTTPS in production. |
| **Google Sheets / CRM** | `WEBHOOK_URL`, `WEBHOOK_SECRET` | See section 4. |
| **Links in emails** | `PUBLIC_BASE_URL` | e.g. `https://forms.your-domain.com` |
| **Local time in emails/PDFs** | `TIMEZONE` | IANA name, e.g. `Asia/Kolkata`. Default `UTC`. |
| **Correct client IPs behind a proxy** | `TRUST_PROXY=1` | Needed for rate limiting on Render, Railway, nginx, etc. |

### Optional tuning

`MAX_FILE_MB` (default 10), `MAX_FILES` (12), `MIN_FILL_SECONDS` (8), `RATE_LIMIT_WINDOW_MINUTES` (15), `RATE_LIMIT_MAX` (10), `EMAIL_ATTACH_UPLOADS_MAX_MB` (15), `DATA_DIR` (`./data`), `PDF_FONT_REGULAR` / `PDF_FONT_BOLD` (see "Known limitations"), `PDF_LOGO` (default `assets/artizia-logo.png`).

---

## 4. Google Sheets setup (optional)

1. Create a Google Sheet and open **Extensions → Apps Script**.
2. Replace the editor contents with `integrations/google-sheets/Code.gs` and save.
3. Open **Project Settings → Script properties** and add `ARTIZIA_TOKEN` with a long random value (for example the output of `openssl rand -hex 24`).
4. Go to **Deploy → New deployment → Web app**. Set *Execute as: Me* and *Who has access: Anyone*. Copy the URL.
5. On the server, set:
   ```
   WEBHOOK_URL=https://script.google.com/macros/s/XXXXXXXX/exec?token=<same token>
   WEBHOOK_SECRET=<any random value>
   ```
6. Restart the server and submit a test form. The script creates three tabs: **Submissions**, **Pieces** and **Cutouts**. It ignores duplicates, so "Resend notifications" won't add the same submission twice.

Apps Script can't read HTTP headers, which is why the token goes in the URL. Keep that URL private. Other receivers (a CRM, Zapier, Make) can verify the `X-Artizia-Signature` header instead:

```js
const expected = 'sha256=' + crypto.createHmac('sha256', WEBHOOK_SECRET).update(rawBody).digest('hex');
// compare with req.headers['x-artizia-signature'] using crypto.timingSafeEqual
```

The webhook body is `{ event: "submission.created", reference, submittedAt, adminUrl, submission }`, where `submission` is the full structured record. See `docs/sample-submission.json`.

---

## 5. Deployment

The app is a single Node process. It needs a **persistent disk** for `DATA_DIR`, which holds the database, uploads and PDFs. **Back that folder up.**

### Any Linux server or VM (recommended)

```bash
git clone … && cd artizia-countertop-studio
npm ci && npm run build
npm prune --omit=dev
cp .env.example .env && nano .env     # TIMEZONE, PUBLIC_BASE_URL, TRUST_PROXY=1, SMTP…, ADMIN…
npm start                             # keep it running with systemd or pm2
```

Put a reverse proxy with HTTPS in front of it (Caddy, or nginx with Let's Encrypt). With nginx, allow uploads with `client_max_body_size 150m;`.

### Docker

```bash
docker build -t artizia-studio .
docker run -d -p 3000:3000 --env-file .env -v artizia-data:/data artizia-studio
```

The Dockerfile is included but **has not been built or run here**, because Docker wasn't available on the development machine.

### Render / Railway / Fly.io

Use the Docker image or `npm ci && npm run build` / `npm start`, attach a persistent volume, and set `DATA_DIR` to its mount path. Serverless hosts such as Vercel or Netlify Functions are **not suitable as-is**, because they have no persistent disk for SQLite and uploads.

### Shared hosting without Node.js (PHP edition)

`npm run build:php` builds a **PHP edition**: one `countertop/` folder that you extract into an existing website, for example on Hostinger shared hosting. It gives you the same form, checks, PDF, email, webhook and admin. Settings are made on an admin page instead of `.env`. Installation, updates and backups are covered in **[php/README.md](php/README.md)**.

---

## 6. Adding products, finishes, thicknesses and edge profiles

These are JSON files that the server re-reads when they change, so **no rebuild or restart is needed**.

### Product catalogue — `config/catalogue.json`

It ships **empty on purpose**, so that no product names, codes, finishes or thicknesses are invented. While it's empty:

- the product field is free text,
- the finish is a free-text preference,
- thickness offers "Other / custom (mm)" and "Not sure — please advise".

Once you fill it in, the form switches automatically to a searchable product list, finish dropdowns and per-product thickness cards:

```json
{
  "finishes": [
    { "id": "polished", "name": "Polished" },
    { "id": "honed", "name": "Honed" }
  ],
  "thicknessesMm": [20, 30],
  "products": [
    {
      "id": "unique-id",
      "name": "Product name as marketed",
      "code": "OPTIONAL-CODE",
      "finishes": ["polished"],
      "thicknessesMm": [20],
      "active": true
    }
  ]
}
```

- `finishes` / `thicknessesMm` on a product limit what that product offers. Leave them out to use the global lists.
- `"active": false` hides a product without deleting it.
- The server rejects inconsistent data, such as a product that lists an undefined finish id.

`config/catalogue.sample.json` shows the structure with obviously fake entries and is used by the tests. The finish names in the example above are only an illustration of the format.

### Edge profiles — `config/edge-profiles.json`

Each profile is a cross-section drawing:

```json
{ "id": "my-profile", "name": "My Profile", "enabled": true, "path": "M0 1H80C90 1 96 8 96 18V54H0" }
```

- **`path`** is SVG path data in a 0–102 × 0–56 box. The top surface is at y = 1 and the bottom at y = 54, and the path is drawn left-open like the reference sheet: start with `M0 1`, run the edge shape down the right side, and end with `H0` along the bottom.
- Instead of `path`, you can give `"image": "/edge-profiles/my-profile.png"` and put the PNG or SVG in `public/edge-profiles/`.
- `"enabled": false` hides a profile from clients.

The 17 profiles were traced as vector paths from the reference sheet you supplied. `docs/edge-profile-trace-check.png` overlays each traced path (red) on the original image for verification.

**Profile 18** (bottom right of the reference sheet) is included but **disabled**, because its label is hidden behind an on-screen "Search image" overlay in the supplied image. Its visible outline (a square step followed by a large convex round) has been traced. Once the Artizia team confirms its name, set `"name"` and `"enabled": true`.

### Other option lists

Roles, project types, applications, cutout types and similar lists are in `shared/options.ts`. Changes there need `npm run build`.

---

## 7. Sample outputs

Generated with fictional data (`npm run sample:spec`):

- `docs/sample-specification.pdf`: the PDF specification sheet (summary, every section, piece and cutout tables, the edge profile drawing, and a top-view X/Y diagram for each cutout).
- `docs/sample-email.html`: the team notification email.
- `docs/sample-submission.json`: the structured record stored in the database and sent to webhooks and CRMs.

### Printable A4 order form (hard copy for clients)

- `print/artizia-order-form-a4.pdf`: a two-page A4 form to print and send to clients.
- `print/artizia-order-form-a4.html`: the same form as a web page. Open it in a browser and print it on A4 at 100 % scale with no margins.

Page 1 asks for name, mobile number, email, product name, number of slabs, and dimensions (End to End and Width in mm, 5 pieces). It also asks for thickness and the edge profile: Eased, Rounded Top & Bottom, Half Bullnose or Full Bullnose. Page 2 is a large square, centred on the page and divided into three equal blank areas.

To rebuild both files after a change, run `npm run print:form`. The script is `scripts/generate-print-form.ts`.

- **Logo:** the header shows only the logo, from `print/assets/artizia-logo.png`. Replace that file to change it.
- **Edge drawings** are taken from `config/edge-profiles.json`. To choose which four edges appear, edit `PRINT_EDGES` in the script.
- **Number of rows:** edit `DIMENSION_ROWS` in the script.
- **Thickness:** if `config/catalogue.json` lists thicknesses, they print as tick boxes. Otherwise the client writes the thickness in.
- **Page check:** the script stops with an error if either page no longer fits on A4.

The script uses Playwright's Chromium to make the PDF. If that isn't installed, it uses Microsoft Edge. You can also choose a browser with `PW_CHANNEL`, for example `PW_CHANNEL=msedge`.

---

## 8. Measurements and cutouts — how the data is captured

- The client picks **one unit** (mm, ft/in or m), and it applies to every measurement. Values are stored **exactly as typed**, together with a millimetre value for the team, e.g. `9 ft 10 in (2,997.2 mm)`. Inches accept fractions such as `10 1/2`.
- If the client changes the unit after entering values, the form **asks first** and only converts if they agree. Nothing is changed silently.
- Each cutout records its **size** (length × width, or diameter for circles) separately from its **position**:
  - **X** is the distance from the **left edge** to the reference point.
  - **Y** is the distance from the **front edge** to the reference point.
  - The reference point is the cutout's *centre* or its *front-left corner*, or *"as shown in the uploaded drawing"*.
  - A live top-view diagram reflects these values, and the form gives a non-blocking warning when a cutout would extend past the countertop.
- Non-rectangular pieces (L, U or irregular) need a drawing or a written description of each side. Approximate area is shown only for rectangular pieces and is labelled as approximate.

---

## 9. Testing

```bash
npm run typecheck
npm test                    # 40 unit + API integration tests (Vitest)
npm run build
npx playwright install chromium    # once; or use PW_CHANNEL=msedge / chrome
npm run test:e2e            # 7 browser scenarios × desktop and mobile = 14 runs
```

The PHP edition has its own parity and HTTP tests in `tests/php/`. They run with `npm test` when PHP is installed. `E2E_TARGET=php npm run test:e2e` runs the browser tests against it. See [php/README.md](php/README.md#tests).

**API tests** start a real server with a temporary database, a local SMTP server and a local webhook receiver. They cover:

- a valid submission with files: every piece, cutout and file stored as a separate row, and the PDF generated
- the email arriving with its PDF and attachments
- the webhook's HMAC signature
- missing fields, malformed payloads, honeypot and too-fast spam
- spoofed file types, missing and undeclared files
- size limits, rate limiting
- SMTP failure being recorded
- admin authentication and blocking of cross-site POSTs
- the CSV exports

**Browser tests** cover the full user journey:

- missing required fields
- multiple pieces (added and removed)
- multiple cutouts, including a circular tap hole with its diameter and X/Y positions
- switching units and confirming the conversion
- choosing an edge profile
- uploading a technical drawing, plus rejected file types and sizes
- reviewing, editing a section and returning to the review
- a successful submission with the PDF download and the admin view
- a server error and a network error, each followed by a retry
- saving and restoring progress
- catalogue-driven products, finishes and thicknesses

---

## 10. Security and privacy notes

- Server-side validation of every field. The JSON structure is checked with Zod, and the business rules are shared with the browser.
- Uploads are limited to PDF, JPG, PNG and WEBP, verified by **file content**, not by name. They are size- and count-limited, stored outside the web root under sanitised names, and only downloadable through the authenticated admin. Admin file downloads use a sandboxing CSP.
- Spam protection: a honeypot field, a minimum time spent on the form, and a per-IP rate limit.
- Security headers via Helmet, including a strict Content Security Policy. Fonts are self-hosted, so the page makes no third-party requests.
- Admin: constant-time credential comparison, a same-origin check on POST actions, and `noindex`.
- CSV exports and the Google Sheets script neutralise spreadsheet formula injection.
- IP addresses are stored only as a salted hash.
- The client's PDF link uses an unguessable per-submission token.
- Drafts (including attached files) are kept **only in the client's own browser** until they submit. "Start over" clears them.

---

## 11. Known limitations and decisions for Artizia

1. **Product catalogue is empty.** Add the real products, finishes and thicknesses to `config/catalogue.json` (section 6).
2. **Edge profile 18** needs its name confirmed before it is enabled.
3. **Reference image rights.** The edge drawings are vector traces of the reference sheet you supplied, and the original is kept in `docs/` for comparison only. If that sheet came from a third party, please confirm you are happy to use profile drawings based on it.
4. **Email and Google Sheets** need real credentials and a live test after deployment: submit one form and check the inbox, the sheet and `/admin`.
5. **PDF fonts.** The PDF uses the bundled Open Sans (`assets/fonts/`), which covers Latin, Greek, Cyrillic and Vietnamese. Names in other scripts (for example Devanagari) appear as `?` in the PDF, though they are stored and emailed correctly. To fix this, set `PDF_FONT_REGULAR`/`PDF_FONT_BOLD` to a font that supports those scripts, such as Noto Sans.
6. **No client confirmation email** is sent. The client gets the on-screen reference and a PDF download. This is easy to add once the email provider is configured.
7. **Privacy notice.** Add a link to Artizia's privacy policy near the submit button if your jurisdiction requires one (for example under India's DPDP Act or the GDPR).
8. **Storage scale.** SQLite plus local files suit a single server. For several servers, move to Postgres and object storage. The storage code is isolated in `server/db.ts` and `server/services/uploads.ts`.

---

## 12. Project structure

```
config/                 catalogue.json, catalogue.sample.json, edge-profiles.json  ← edit these
assets/                 PDF logo and Open Sans TTFs used by the PDF specification sheet
public/                 favicon, web logo, Open Sans web fonts (public/fonts/)
shared/                 types, validation, units, options, countries, spec builder (browser + server)
src/                    React app
  steps/                one component per wizard step + success screen
  components/           fields, file upload, product search, stepper, error summary
  diagrams/             edge profile, piece and cutout (X/Y) diagrams
  state/                draft persistence (localStorage), file store (IndexedDB)
server/
  index.ts, app.ts      entry point and Express app
  config.ts             environment variables
  db.ts                 SQLite schema and queries
  routes/api.ts         /api/config, /api/submissions, client PDF download
  routes/admin.ts       admin dashboard and CSV exports
  services/             pdf, notify (email + webhook), uploads, spec HTML, references
integrations/google-sheets/Code.gs
docs/                   sample PDF, email, JSON; edge-profile trace check
print/                  printable A4 order form (PDF + HTML) — npm run print:form
tests/                  unit, api, php (Vitest) and e2e (Playwright)
php/                    PHP edition for shared hosting: public/ (entry points, .htaccess), private/ (code), dev-router.php
scripts/build-php.mjs   builds dist/php/countertop/ and its install/update zips
```
