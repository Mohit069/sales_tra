import { expect, request as pwRequest, test, type Page } from '@playwright/test';
import type { FormData } from '../../shared/types';
import { TINY_PDF, validForm } from '../fixtures/forms';

const SHOTS = process.env.SHOTS ? `tests/.tmp/shots` : '';
/** E2E_TARGET=php runs the same tests against the PHP edition, served from /countertop/ (see playwright.config.ts). */
const PHP = process.env.E2E_TARGET === 'php';
const SAMPLE_URL = PHP ? 'http://127.0.0.1:3212/countertop/' : 'http://127.0.0.1:3202';
const ADMIN = { user: 'artizia-admin', password: 'e2e-test-password-1' };
const DRAFT_KEY = 'artizia-countertop-draft-v1';
const STEP = { contact: 0, project: 1, surface: 2, dimensions: 3, cutouts: 4, thickness: 5, edge: 6, fabrication: 7, review: 8 };

const byId = (page: Page, id: string) => page.locator(`[id="${id}"]`);
const option = (page: Page, text: string | RegExp, scope = page.locator('body')) =>
  scope.locator('label').filter({ hasText: typeof text === 'string' ? new RegExp(`^${escape(text)}$`) : text });
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const next = (page: Page) => page.getByRole('button', { name: /^(Continue|Save & return to review)/ }).click();
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 2, name });

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png`, fullPage: true });
}

/**
 * Puts a saved draft in localStorage before the app starts, so a test can begin at any step.
 * (Writing it after the page has loaded races the app's own debounced save of an empty draft.)
 * The draft is written on the next page load only; later reloads keep whatever the app saved.
 */
async function seed(page: Page, form: FormData, step: number) {
  const once = `seeded-${Math.random()}`;
  await page.addInitScript(([key, value, flag]) => {
    if (sessionStorage.getItem(flag)) return;
    sessionStorage.setItem(flag, '1');
    localStorage.setItem(key, value);
  }, [DRAFT_KEY, JSON.stringify({
    version: 1, form, stepIndex: step, maxVisited: 8, startedAt: Date.now() - 120000, savedAt: Date.now(),
  }), once] as const);
  await page.goto('./');
}

/** The admin dashboard: HTTP Basic Auth on the Node server; the sign-in page (or first-run setup) on the PHP edition. */
async function openAdmin(baseURL: string) {
  if (!PHP) return pwRequest.newContext({ baseURL, httpCredentials: { username: ADMIN.user, password: ADMIN.password } });
  const ctx = await pwRequest.newContext({ baseURL, extraHTTPHeaders: { Origin: new URL(baseURL).origin } });
  const page = await ctx.get('admin/login');
  const csrf = /name="csrf" value="([^"]+)"/.exec(await page.text())![1];
  const setup = page.url().endsWith('/admin/setup');
  const res = await ctx.post(setup ? 'admin/setup' : 'admin/login', {
    form: setup ? { csrf, user: ADMIN.user, password: ADMIN.password, confirm: ADMIN.password } : { csrf, user: ADMIN.user, password: ADMIN.password },
  });
  expect(res.ok()).toBe(true);
  return ctx;
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => localStorage.clear());
});

test('missing required fields are explained and can be fixed', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1, name: 'Artizia Countertop Studio' })).toBeVisible();
  await next(page);
  const summary = page.getByRole('alert');
  await expect(summary).toContainText('Please check 5 details');
  await expect(summary).toContainText('Please enter your full name.');
  await expect(summary).toContainText('Please enter your mobile number.');
  await shot(page, '01-contact-errors');

  await summary.getByRole('link', { name: /full name/ }).click();
  const name = page.getByLabel('Full name');
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await name.fill('Priya Sharma');
  await expect(name).not.toHaveAttribute('aria-invalid', 'true');
  await expect(summary).toContainText('Please check 4 details');

  await page.getByRole('textbox', { name: /^Mobile number/ }).fill('98765');
  await page.getByLabel('Email address').fill('priya@');
  await next(page);
  await expect(summary).toContainText('Please enter a valid mobile number');
  await expect(summary).toContainText('Please enter a valid email address');

  await page.getByRole('textbox', { name: /^Mobile number/ }).fill('98765 43210');
  await page.getByLabel('Email address').fill('priya@example.com');
  await page.getByLabel('Project address').fill('12 Example Road');
  await page.getByLabel('City').fill('Mumbai');
  await next(page);
  await expect(heading(page, 'Project Details')).toBeVisible();
});

test('complete journey: pieces, cutouts, edge, upload, review, edit and submit', async ({ page, baseURL }) => {
  await page.goto('./');
  // Step 1 — contact (country defaults from the browser locale: en-IN → India)
  await expect(page.locator('.phone__code-display').first()).toContainText('IN +91');
  await page.getByLabel('Full name').fill('Priya Sharma');
  await page.getByRole('textbox', { name: /^Mobile number/ }).fill('98765 43210');
  await page.locator('#f-contact\\.whatsappSameAsMobile').check();
  await page.getByLabel('Email address').fill('priya@example.com');
  await option(page, 'WhatsApp').click();
  await page.getByLabel('Project address').fill('12 Example Road, Bandra West');
  await page.getByLabel('City').fill('Mumbai');
  await shot(page, '02-contact-filled');
  await next(page);

  // Step 2 — project
  await expect(heading(page, 'Project Details')).toBeVisible();
  await page.getByLabel('Project type').selectOption('residential');
  await option(page, 'Kitchen Countertop').click();
  await option(page, 'Kitchen Island').click();
  await option(page, 'Measurements Completed').click();
  await page.getByLabel('Number of countertop pieces').fill('2');
  await option(page, 'New Installation').click();
  await shot(page, '03-project');
  await next(page);

  // Step 3 — surface (no catalogue configured → free text)
  await expect(heading(page, 'Select Your Artizia Surface')).toBeVisible();
  await page.getByLabel('Product name / colour').fill('Colour name as typed by client');
  await shot(page, '04-surface');
  await next(page);

  // Step 4 — dimensions: two groups were created from "Number of countertop pieces"
  await expect(heading(page, 'Countertop Dimensions')).toBeVisible();
  await expect(page.locator('section.group')).toHaveCount(2);
  await option(page, 'Millimetres (mm)').click();
  await byId(page, 'f-dimensions.pieces.0.name').fill('Main Kitchen Counter');
  await byId(page, 'f-dimensions.pieces.0.length').fill('3000');
  await byId(page, 'f-dimensions.pieces.0.width').fill('600');
  await expect(page.locator('section.group').first()).toContainText('≈ 9 ft 10 1/8 in');
  await expect(page.locator('section.group').first()).toContainText('1.8 m² (19.4 sq ft)');
  await byId(page, 'f-dimensions.pieces.1.name').fill('Kitchen Island');
  await byId(page, 'f-dimensions.pieces.1.length').fill('1800');
  await byId(page, 'f-dimensions.pieces.1.width').fill('900');
  await page.getByRole('button', { name: 'Add Another Countertop Piece' }).click();
  await expect(page.locator('section.group')).toHaveCount(3);
  await page.getByRole('button', { name: 'Remove Piece 3' }).click();
  await expect(page.locator('section.group')).toHaveCount(2);
  await expect(page.getByText('Total approx. area:')).toContainText('3.42 m²');
  await shot(page, '05-dimensions');
  await next(page);

  // Step 5 — cutouts
  await expect(heading(page, 'Sink, Hob & Other Cutouts')).toBeVisible();
  await next(page); // unanswered → error
  await expect(page.getByRole('alert')).toContainText('Please select the cutouts you need');
  await option(page, 'Sink Cutout').click();
  await option(page, 'Hob / Cooktop Cutout').click();
  const groups = page.locator('section.group');
  await expect(groups).toHaveCount(2);

  await byId(page, 'f-cutouts.items.0.pieceId').selectOption({ label: '1. Main Kitchen Counter' });
  await byId(page, 'f-cutouts.items.0.length').fill('800');
  await byId(page, 'f-cutouts.items.0.width').fill('450');
  await byId(page, 'f-cutouts.items.0.x').fill('900');
  await byId(page, 'f-cutouts.items.0.y').fill('300');
  const sinkDiagram = groups.nth(0).locator('figure');
  await expect(sinkDiagram).toContainText('X = 900 mm');
  await expect(sinkDiagram).toContainText('Y = 300 mm');
  await expect(sinkDiagram).toContainText('Length 3000 mm');
  await expect(sinkDiagram.locator('figcaption')).toContainText('to the centre of the cutout');

  await byId(page, 'f-cutouts.items.1.pieceId').selectOption({ label: '1. Main Kitchen Counter' });
  await option(page, 'Front-left corner of cutout', groups.nth(1)).click();
  await expect(groups.nth(1).locator('figcaption')).toContainText('to the front-left corner of the cutout');
  await byId(page, 'f-cutouts.items.1.length').fill('560');
  await byId(page, 'f-cutouts.items.1.width').fill('490');
  await byId(page, 'f-cutouts.items.1.x').fill('2100');
  await byId(page, 'f-cutouts.items.1.y').fill('55');

  // A third cutout: tap hole, circular → asks for a diameter instead of length × width
  await page.getByRole('button', { name: 'Add Another Cutout' }).click();
  await expect(groups).toHaveCount(3);
  await byId(page, 'f-cutouts.items.2.type').selectOption('tap');
  await byId(page, 'f-cutouts.items.2.pieceId').selectOption({ label: '1. Main Kitchen Counter' });
  await option(page, 'Circular', groups.nth(2)).click();
  await expect(byId(page, 'f-cutouts.items.2.diameter')).toBeVisible();
  await expect(byId(page, 'f-cutouts.items.2.length')).toHaveCount(0);
  await byId(page, 'f-cutouts.items.2.diameter').fill('35');
  await byId(page, 'f-cutouts.items.2.x').fill('100');
  await byId(page, 'f-cutouts.items.2.y').fill('590');
  await expect(groups.nth(2)).toContainText('extend past the back edge'); // centre 590 + radius 17.5 > 600 mm depth
  await byId(page, 'f-cutouts.items.2.x').fill('900');
  await byId(page, 'f-cutouts.items.2.y').fill('540');
  await expect(groups.nth(2).getByText('Please double-check these numbers')).toHaveCount(0);
  await shot(page, '06-cutouts');
  await next(page);

  // Step 6 — thickness (no catalogue thicknesses → Other / Not sure)
  await expect(heading(page, 'Slab Thickness')).toBeVisible();
  await expect(page.getByRole('radiogroup').locator('label')).toHaveCount(2);
  await option(page, /^Other/).click();
  await page.getByLabel('Required thickness').fill('20');
  await shot(page, '07-thickness');
  await next(page);

  // Step 7 — edge profile
  await expect(heading(page, 'Choose Your Edge Profile')).toBeVisible();
  await expect(page.locator('.edge-card')).toHaveCount(18); // 17 profiles + "Help me choose"
  await option(page, 'Ogee').click();
  await expect(page.getByRole('radio', { name: 'Ogee', exact: true })).toBeChecked();
  await shot(page, '08-edge');
  await next(page);

  // Step 8 — fabrication: upload a technical drawing
  await expect(heading(page, 'Additional Fabrication Requirements')).toBeVisible();
  await option(page, 'Yes', page.locator('fieldset').filter({ hasText: 'Backsplash required?' })).click();
  await byId(page, 'f-fabrication.backsplashHeight').fill('100');
  await byId(page, 'f-fabrication.drawingFiles').setInputFiles({ name: 'Kitchen plan.pdf', mimeType: 'application/pdf', buffer: TINY_PDF });
  await expect(page.getByRole('list', { name: 'Attached files' })).toContainText('Kitchen plan.pdf');
  await shot(page, '09-fabrication');
  await next(page);

  // Step 9 — review
  await expect(heading(page, 'Review & Submit')).toBeVisible();
  const review = page.locator('main');
  await expect(review).toContainText('Main Kitchen Counter');
  await expect(review).toContainText('800 mm × 450 mm');
  await expect(review).toContainText('Front-left corner of cutout');
  await expect(review).toContainText('Ø 35 mm');
  await expect(review).toContainText('Custom requirement — 20 mm');
  await expect(review).toContainText('Kitchen plan.pdf');
  await expect(review.locator('.review-section').filter({ hasText: 'Edge Profile' })).toContainText('Ogee');

  // Edit a section and come straight back to the review
  await page.getByRole('button', { name: 'Edit Client Information' }).click();
  await expect(heading(page, 'Your Details')).toBeVisible();
  await page.getByLabel('Company / studio name').fill('Studio Lumen');
  await page.getByRole('button', { name: 'Save & return to review' }).click();
  await expect(heading(page, 'Review & Submit')).toBeVisible();
  await expect(review).toContainText('Studio Lumen');

  // The confirmation is required
  await page.getByRole('button', { name: 'Submit My Countertop Requirements' }).click();
  await expect(page.locator('.confirm-box')).toContainText('Please confirm the information is accurate');
  await page.locator('#f-confirmAccuracy').check();
  await shot(page, '10-review');
  await page.getByRole('button', { name: 'Submit My Countertop Requirements' }).click();

  // Success
  await expect(page.getByRole('heading', { name: 'Thank you for choosing Artizia.' })).toBeVisible();
  await expect(page.getByText('Your countertop requirements have been submitted successfully.')).toBeVisible();
  const reference = (await page.locator('.ref-box__value').textContent())!.trim();
  expect(reference).toMatch(/^ART-\d{6}-[0-9A-Z]{5}$/);
  await shot(page, '11-success');

  const href = await page.getByRole('link', { name: 'Download my specification (PDF)' }).getAttribute('href');
  const pdf = await page.request.get(href!);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');

  // Draft is cleared after submitting
  expect(await page.evaluate((k) => localStorage.getItem(k), DRAFT_KEY)).toBeNull();

  // The team can see it in the admin dashboard
  const admin = await openAdmin(baseURL!);
  const list = await admin.get('admin');
  expect(await list.text()).toContain(reference);
  const detail = await (await admin.get(`admin/submissions/${reference}`)).text();
  expect(detail).toContain('Studio Lumen');
  expect(detail).toContain('Kitchen plan.pdf');
  await admin.dispose();
});

test('changing the unit asks before converting existing measurements', async ({ page }) => {
  await seed(page, validForm(), STEP.dimensions);
  await expect(heading(page, 'Countertop Dimensions')).toBeVisible();
  await option(page, 'Feet and inches (ft/in)').click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText("You've already entered");
  await dialog.getByRole('button', { name: 'Keep mm' }).click();
  await expect(byId(page, 'f-dimensions.pieces.0.length')).toHaveValue('3000');
  await expect(page.getByRole('radio', { name: 'Millimetres (mm)' })).toBeChecked();

  await option(page, 'Feet and inches (ft/in)').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Convert my measurements' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Converted' })).toContainText('from mm to ft/in');
  await expect(byId(page, 'f-dimensions.pieces.0.length')).toHaveValue('9');
  await expect(byId(page, 'f-dimensions.pieces.0.length-in')).toHaveValue('10 1/8');
  await expect(page.locator('section.group').first()).toContainText('= 3,000.4 mm');
  await shot(page, '12-units-ftin');

  // Cutout positions were converted too, and the review shows entered value + mm
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(byId(page, 'f-cutouts.items.0.x')).toHaveValue('2');
  await expect(byId(page, 'f-cutouts.items.0.x-in')).toHaveValue('11 7/16');
});

test('progress is saved on the device and restored after a reload', async ({ page }) => {
  await page.goto('./');
  await page.getByLabel('Full name').fill('Draft Person');
  await page.getByLabel('City').fill('Pune');
  await expect(page.getByText('Progress saved on this device')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Full name')).toHaveValue('Draft Person');
  await expect(page.getByLabel('City')).toHaveValue('Pune');
  await expect(page.getByText('Welcome back')).toBeVisible();
});

test('uploads are checked for type and size in the browser', async ({ page }) => {
  await seed(page, validForm(), STEP.fabrication);
  const input = byId(page, 'f-fabrication.drawingFiles');
  await input.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expect(page.getByText('"notes.txt" is not a supported file type')).toBeVisible();
  await input.setInputFiles({ name: 'huge.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([TINY_PDF, Buffer.alloc(10 * 1024 * 1024 + 1)]) });
  await expect(page.getByText('"huge.pdf" is larger than 10 MB')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Attached files' })).toHaveCount(0);
});

test('server and network errors are reported and the client can retry', async ({ page }) => {
  await seed(page, validForm(), STEP.review);
  const submit = page.getByRole('button', { name: 'Submit My Countertop Requirements' });

  await page.route('**/api/submissions', (route) => route.fulfill({
    status: 500, contentType: 'application/json',
    body: JSON.stringify({ error: 'server', message: 'Something went wrong on our side. Your answers are still saved on this device — please try again shortly.' }),
  }));
  await submit.click();
  await expect(page.getByText('Your requirements were not submitted.')).toBeVisible();
  await expect(page.getByText('Something went wrong on our side.')).toBeVisible();

  await page.unroute('**/api/submissions');
  await page.route('**/api/submissions', (route) => route.abort('internetdisconnected'));
  await submit.click();
  await expect(page.getByText('We could not reach the server.')).toBeVisible();
  await shot(page, '13-network-error');

  await page.unroute('**/api/submissions');
  await submit.click();
  await expect(page.getByRole('heading', { name: 'Thank you for choosing Artizia.' })).toBeVisible();
});

test.describe('with a product catalogue configured', () => {
  test.use({ baseURL: SAMPLE_URL });

  test('products, finishes and thicknesses come from the catalogue', async ({ page }) => {
    const form = validForm();
    form.surface = { ...form.surface, productName: '', productId: '', finish: '' };
    form.thickness = { choice: '', customValue: '', notes: '' };
    await seed(page, form, STEP.surface);
    const product = page.getByRole('combobox', { name: /Product name/ });
    await product.fill('Three');
    await expect(page.getByText('No match in our list')).toBeVisible(); // inactive product is hidden
    await product.fill('two');
    await page.getByRole('option', { name: /Sample Surface Two/ }).click();
    await expect(page.getByLabel('Product code')).toHaveValue('SMP-002');
    await expect(page.getByLabel('Surface finish').locator('option')).toHaveText(['Select a finish', 'Sample Finish A', 'Not sure — please advise']);

    await product.fill('SMP-001');
    await product.press('Enter');
    await expect(product).toHaveValue('Sample Surface One');
    await expect(page.getByLabel('Surface finish').locator('option')).toHaveText(['Select a finish', 'Sample Finish A', 'Sample Finish B', 'Not sure — please advise']);
    await shot(page, '14-catalogue-surface');

    await page.getByRole('button', { name: 'Continue' }).click(); // dimensions
    await page.getByRole('button', { name: 'Continue' }).click(); // cutouts
    await page.getByRole('button', { name: 'Continue' }).click(); // thickness
    await expect(heading(page, 'Slab Thickness')).toBeVisible();
    const cards = page.getByRole('radiogroup').locator('label');
    await expect(cards).toHaveText([/20\s*mm/, /30\s*mm/, /Other/, /Not sure/]);
    await shot(page, '15-catalogue-thickness');
  });
});
