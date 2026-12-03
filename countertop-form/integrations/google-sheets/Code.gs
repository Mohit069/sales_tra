/**
 * Artizia Countertop Studio → Google Sheets
 * ------------------------------------------------------------------
 * Receives the signed webhook sent by the Artizia server after each
 * submission and appends rows to three tabs in this spreadsheet:
 *   Submissions — one row per submission
 *   Pieces      — one row per countertop piece
 *   Cutouts     — one row per cutout
 *
 * SETUP (about 5 minutes) — see README "Google Sheets" for screenshots-free steps:
 *  1. Create a Google Sheet. Extensions → Apps Script. Paste this file, save.
 *  2. Project Settings → Script properties → add ARTIZIA_TOKEN = <long random string>.
 *  3. Deploy → New deployment → Web app. Execute as: Me. Who has access: Anyone.
 *  4. Copy the web app URL and set on the Artizia server:
 *        WEBHOOK_URL=https://script.google.com/macros/s/XXXX/exec?token=<the same token>
 *  5. Submit a test form and check the sheet.
 *
 * Note: Apps Script web apps cannot read HTTP headers, so the shared token is passed
 * in the URL (server-to-server over HTTPS). Keep the URL private.
 */

var SUBMISSION_HEADERS = [
  'Reference', 'Submitted (UTC)', 'Client name', 'Company', 'Role', 'Email', 'Mobile', 'WhatsApp',
  'Address', 'City', 'State / region', 'Country', 'Preferred contact', 'Project name', 'Project type',
  'Applications', 'Project stage', 'Expected installation', 'Pieces (stated)', 'New / replacement',
  'Product / colour', 'Product code', 'Finish', 'Slab selection', 'Quantity', 'Unit', 'Total area (m²)',
  'Cutouts required', 'Cutout count', 'Thickness', 'Edge profile', 'Custom edge', 'Backsplash',
  'Backsplash height', 'Waterfall edge', 'Fabrication instructions', 'Files', 'Admin link'
];
var PIECE_HEADERS = ['Reference', '#', 'Name', 'Shape', 'Length (entered)', 'Length (mm)', 'Width (entered)', 'Width (mm)', 'Qty', 'Area (m²)', 'Notes'];
var CUTOUT_HEADERS = ['Reference', '#', 'Type', 'Piece', 'Qty', 'Shape', 'Length (mm)', 'Width (mm)', 'Diameter (mm)',
  'Reference point', 'X entered', 'X (mm)', 'Y entered', 'Y (mm)', 'Notes', 'Checks'];

function doPost(e) {
  try {
    var expected = PropertiesService.getScriptProperties().getProperty('ARTIZIA_TOKEN');
    var token = (e && e.parameter && e.parameter.token) || '';
    if (!expected || token !== expected) return json_({ ok: false, error: 'unauthorized' });

    var body = JSON.parse(e.postData.contents);
    if (body.event !== 'submission.created' || !body.submission) return json_({ ok: false, error: 'unexpected payload' });
    var s = body.submission;
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      var main = sheet_(ss, 'Submissions', SUBMISSION_HEADERS);
      // Idempotent: "Resend notifications" in the admin dashboard will not create duplicates.
      if (main.getLastRow() > 1 && main.getRange(2, 1, main.getLastRow() - 1, 1).createTextFinder(s.reference).matchEntireCell(true).findNext()) {
        return json_({ ok: true, duplicate: true });
      }
      var c = s.client, p = s.project, pr = s.product, f = s.fabrication;
      main.appendRow(safe_([
        s.reference, s.submittedAt, c.fullName, c.company, c.role, c.email, c.mobile.e164 || c.mobile.display,
        c.whatsapp ? (c.whatsapp.e164 || c.whatsapp.display) : '', c.address, c.city, c.state, c.country.name,
        c.preferredContact, p.projectName, p.projectType, p.applications.join(', '), p.stage, p.expectedInstallDate,
        p.pieceCount, p.installationType, pr.name, pr.code, pr.finish, pr.slabSelection, pr.quantity,
        s.dimensions.unitLabel, s.dimensions.totalAreaSqm, s.cutouts.required ? 'Yes' : 'No', s.cutouts.items.length,
        s.thickness.display, s.edgeProfile.name, s.edgeProfile.customRequirement, f.backsplash,
        f.backsplashHeight ? f.backsplashHeight.display : '', f.waterfallEdge, f.instructions,
        s.files.map(function (x) { return x.name; }).join(', '), body.adminUrl || ''
      ]));

      var pieces = sheet_(ss, 'Pieces', PIECE_HEADERS);
      s.dimensions.pieces.forEach(function (pc) {
        pieces.appendRow(safe_([s.reference, pc.index, pc.name, pc.shapeLabel,
          pc.length ? pc.length.entered : '', pc.length ? pc.length.mm : '',
          pc.width ? pc.width.entered : '', pc.width ? pc.width.mm : '', pc.quantity, pc.areaSqm, pc.notes]));
      });

      var cutouts = sheet_(ss, 'Cutouts', CUTOUT_HEADERS);
      s.cutouts.items.forEach(function (ct) {
        cutouts.appendRow(safe_([s.reference, ct.index, ct.typeLabel, ct.pieceName, ct.quantity, ct.shapeLabel,
          ct.length ? ct.length.mm : '', ct.width ? ct.width.mm : '', ct.diameter ? ct.diameter.mm : '',
          ct.referenceLabel, ct.x ? ct.x.entered : '', ct.x ? ct.x.mm : '', ct.y ? ct.y.entered : '', ct.y ? ct.y.mm : '',
          ct.notes, ct.warnings.join(' | ')]));
      });
    } finally {
      lock.releaseLock();
    }
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

function sheet_(ss, name, headers) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.appendRow(headers);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }
  return sh;
}

/** Prevents spreadsheet formula injection from client-entered text. */
function safe_(values) {
  return values.map(function (v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'string' && /^[=+\-@]/.test(v)) return "'" + v;
    return v;
  });
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
