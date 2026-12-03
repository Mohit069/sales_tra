# Artizia Countertop Studio: PHP edition

This is the same countertop form for **web hosting that runs PHP but not Node.js**, such as Hostinger's shared plans. It installs as one folder inside a website you already have (for example `https://your-site/countertop/`) and leaves the rest of that site alone.

It does what the Node edition does:

- the same web form, built from the same source
- the same checks on every answer, with the same messages
- the same PDF specification sheet
- the same email to the team, with the PDF and uploaded files attached
- the same optional signed webhook (for example to Google Sheets)
- the same admin dashboard, with the same CSV exports

Automated tests feed the PHP and TypeScript code the same inputs and require identical answers. They cover 857 generated submissions, the email HTML and text, the HTTP error responses and the CSV exports.

What is different:

| | Node edition | PHP edition |
|---|---|---|
| Admin sign-in | Browser password box (`ADMIN_USER` / `ADMIN_PASSWORD`) | Sign-in page. The account is created on the first visit to `/admin`. |
| Email and webhook settings | `.env` file | **Settings** page in the admin, or `private/config.php` |
| PDF engine | PDFKit | Built-in PDF writer with the same layout, fonts and logo |
| Catalogue | `config/catalogue.json` | `private/config/catalogue.json` (same format) |

## Requirements

- PHP 8.1 or newer, with `pdo_sqlite`, `mbstring` and `openssl`. `curl` is needed for the webhook and `intl` is recommended. Hostinger's PHP 8.3 has all of them.
- Apache or LiteSpeed with `.htaccess` support (`mod_rewrite` and `mod_headers`). On nginx, see the end of this file.

## Build

```bash
npm run build:php                      # for https://your-site/countertop/
node scripts/build-php.mjs --base /quote/   # or another folder name
```

This creates the following in `dist/php/`:

- `countertop/`: the folder to upload
- `artizia-countertop-php-install.zip`: for the first installation
- `artizia-countertop-php-update.zip`: for later updates

Neither zip contains orders, uploads, settings or the admin account.

## First installation (Hostinger hPanel)

1. **Upload the files.**
   1. In hPanel, open **File Manager** for the website and go into `public_html`.
   2. Upload `artizia-countertop-php-install.zip` there.
   3. Right-click the zip, choose **Extract**, and extract it into `public_html`.
   4. Check that you now have `public_html/countertop/`, then delete the zip.
2. **Create the admin account.** Open `https://your-site/countertop/admin` and choose a username and a password of at least 10 characters. For safety, this page only stays open for 24 hours after the first visit.
3. **Set up email.** The **Settings** page opens next. Fill in:
   - **Team email address(es):** who receives each order.
   - **Sender:** for example `Artizia Countertop Studio <orders@your-domain>`.
   - **SMTP server:** for a Hostinger mailbox, use `smtp.hostinger.com`, port `465`, security *Automatic* or *SSL/TLS*. Use the mailbox address as the username and the mailbox password.

   Press **Save settings**, then **Send test email**, and check the inbox (and spam folder).
4. **Place a test order.** Go to `https://your-site/countertop/`, submit an order, and check that:
   - the email arrives with the PDF attached
   - the order shows in the admin
5. **Check the protection.** Open `https://your-site/countertop/private/config/catalogue.json`. You must see **403 Forbidden**. If you see the file instead, `.htaccess` is not working on this host; ask the host to enable it before taking real orders.

## Updating to a new version

Upload `artizia-countertop-php-update.zip` to `public_html` and extract it over the existing folder, allowing it to overwrite files. The update leaves these alone:

- orders, uploads and PDFs
- settings and the admin account
- any edits you made to `private/config/`

## Where things are kept

Everything is inside `countertop/private/`, which the web server never serves:

| Path | What it is |
|---|---|
| `private/data/submissions.db` | All orders, with pieces, cutouts and files as separate rows (SQLite) |
| `private/data/uploads/<reference>/` | The client's uploaded files |
| `private/data/pdf/<reference>.pdf` | The specification sheets |
| `private/data/settings.json` | What you saved on the Settings page, including the SMTP password |
| `private/data/admin.json` | The admin username and password hash |
| `private/data/logs/app.log` | Errors and delivery results |
| `private/config/catalogue.json`, `edge-profiles.json` | Products, finishes, thicknesses and edge profiles (format: main README, section 6) |

**Back up `private/data/` regularly.** You can download it with File Manager; Hostinger's automatic backups include it too.

## Forgotten admin password

1. In File Manager, delete these two files:
   - `countertop/private/data/admin.json`
   - `countertop/private/data/setup-started`
2. Open `/countertop/admin` again and create a new account.

Orders are not affected.

## Optional `private/config.php`

Copy `private/config.sample.php` to `private/config.php` to change:

- upload limits
- spam and rate-limit settings
- where the data is kept

Values saved on the Settings page take priority. To keep the data outside `public_html`, set `'data_dir' => '/home/<account>/countertop-data'` before the first order, or move the existing `data` folder there.

## Running it locally

```bash
npm run build:php
php -S 127.0.0.1:3203 -t dist/php php/dev-router.php
```

Then open http://127.0.0.1:3203/countertop/. The router stands in for `.htaccess`. Without settings, data goes to `dist/php/countertop/private/data/`.

## Tests

- `npm test` includes `tests/php/` when PHP is available. If `php` is not on the PATH, set `PHP_BIN` (on Windows, XAMPP's `C:/xampp/php/php.exe` is found automatically). The tests cover:
  - **parity** (`parity.test.ts`): payload checks, validation, records, sections, units, dates, and the email HTML and text, against the TypeScript code
  - **HTTP** (`http.test.ts`):
    - submissions with uploads
    - the stored record compared with the Node one
    - PDF download tokens
    - email over plain, SSL and STARTTLS connections with login
    - the signed webhook
    - error answers compared with the Node server
    - the private folder blocked
    - admin setup, sign-in, throttling, CSRF and cross-site blocking
    - status, resend, settings and test email
    - password change
    - CSV exports compared byte for byte with the Node edition reading the same database
    - SMTP failure and rate limits
- `E2E_TARGET=php npm run test:e2e` runs the browser tests against the built PHP edition at `/countertop/`. Build it first with `npm run build:php`.
- To check the PDF by eye, run `php tests/php/pdf-smoke.php form.json out.pdf`.

## nginx

nginx does not read `.htaccess`. Add the equivalent rules to the server block:

```nginx
location ^~ /countertop/private/ { deny all; }
location ~ ^/countertop/(api|admin)(/|$) {
    include fastcgi_params;
    fastcgi_param SCRIPT_FILENAME $document_root/countertop/$1/index.php;
    fastcgi_param SCRIPT_NAME /countertop/$1/index.php;
    fastcgi_pass unix:/run/php/php-fpm.sock;
}
location /countertop/ { try_files $uri /countertop/index.html; }
```
