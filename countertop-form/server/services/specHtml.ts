/**
 * Renders spec sections as HTML with inline styles, so the same markup works
 * in email clients and in the admin dashboard.
 */
import type { SpecSection, SubmissionRecord } from '../../shared/spec';

export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const C = {
  ink: '#111111',
  muted: '#6b6b6b',
  line: '#e6e6e6',
  band: '#f5f5f5',
  accent: '#111111',
  warn: '#c2410c',
};

/** Open Sans where available; most email clients fall back to Arial. */
const FONT = "font-family:openSans,'openSans Fallback','Open Sans',Arial,sans-serif;";

function nl2br(s: string): string {
  return esc(s).replace(/\n/g, '<br>');
}

export function renderSections(sections: SpecSection[]): string {
  return sections.map((section) => {
    const rows = section.rows.map(([label, value]) => `
      <tr>
        <td style="${FONT}padding:7px 12px 7px 0;color:${C.muted};font-size:13px;vertical-align:top;width:38%;border-bottom:1px solid ${C.line};">${esc(label)}</td>
        <td style="${FONT}padding:7px 0;color:${C.ink};font-size:14px;vertical-align:top;border-bottom:1px solid ${C.line};">${nl2br(value)}</td>
      </tr>`).join('');

    const tables = section.tables.map((table) => {
      const head = table.columns.map((col) => `<th style="${FONT}text-align:left;padding:7px 8px;background:${C.band};color:${C.muted};font-size:12px;font-weight:600;border-bottom:1px solid ${C.line};">${esc(col)}</th>`).join('');
      const body = table.rows.map((row, ri) => {
        const cells = row.map((cell) => `<td style="${FONT}padding:8px;font-size:13px;color:${C.ink};vertical-align:top;border-bottom:1px solid ${C.line};">${esc(cell)}</td>`).join('');
        const notes = table.footnotes?.[ri] ?? [];
        const noteRow = notes.length
          ? `<tr><td colspan="${row.length}" style="${FONT}padding:2px 8px 10px;font-size:12px;border-bottom:1px solid ${C.line};">${notes.map((n) => `<div style="color:${n.startsWith('Check:') ? C.warn : C.muted};">${nl2br(n)}</div>`).join('')}</td></tr>`
          : '';
        return `<tr>${cells}</tr>${noteRow}`;
      }).join('');
      return `<div style="overflow-x:auto;margin-top:10px;"><table role="presentation" cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;min-width:520px;"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
    }).join('');

    const note = section.note ? `<p style="${FONT}margin:8px 0 0;color:${C.muted};font-size:12px;">${esc(section.note)}</p>` : '';

    return `
      <div style="margin:0 0 26px;">
        <h2 style="${FONT}margin:0 0 8px;padding-bottom:6px;font-size:15px;color:${C.ink};font-weight:700;border-bottom:1px solid ${C.ink};">${esc(section.title)}</h2>
        ${rows ? `<table role="presentation" cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;">${rows}</table>` : ''}
        ${tables}
        ${note}
      </div>`;
  }).join('');
}

/** Inline SVG of the chosen edge profile (safe: path data comes from server-side config). */
export function edgeProfileSvg(record: SubmissionRecord, width = 150): string {
  if (!record.edgeProfile.path || !/^[MLHVCZmlhvcz0-9.\s,-]+$/.test(record.edgeProfile.path)) return '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -3 108 62" width="${width}" height="${Math.round(width * 0.574)}" role="img" aria-label="${esc(record.edgeProfile.name)}"><path d="${record.edgeProfile.path}" fill="#ebebeb" stroke="${C.ink}" stroke-width="2" stroke-linejoin="round"/></svg>`;
}

export function renderEmailHtml(record: SubmissionRecord, sections: SpecSection[], links: { admin?: string }): string {
  const c = record.client;
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(record.reference)}</title></head>
<body style="margin:0;padding:0;background:#ffffff;">
  <div style="max-width:760px;margin:0 auto;padding:24px 16px;">
    <div style="background:#ffffff;border:1px solid ${C.line};border-radius:10px;padding:28px 28px 8px;">
      <div style="${FONT}font-size:22px;font-weight:700;letter-spacing:.2em;color:${C.ink};">ARTIZIA</div>
      <div style="${FONT}font-size:13px;font-weight:600;color:${C.muted};margin-top:2px;">Countertop Studio · New specification</div>
      <div style="margin:20px 0 24px;padding:14px 16px;background:${C.band};border-radius:8px;">
        <div style="${FONT}font-size:13px;color:${C.muted};">Reference</div>
        <div style="${FONT}font-size:20px;font-weight:600;color:${C.ink};letter-spacing:.04em;">${esc(record.reference)}</div>
        <div style="${FONT}font-size:14px;color:${C.ink};margin-top:6px;">${esc(c.fullName)}${c.company ? ` · ${esc(c.company)}` : ''} — ${esc(c.city)}, ${esc(c.country.name)}</div>
        <div style="${FONT}font-size:14px;color:${C.ink};margin-top:2px;">${esc(c.mobile.display)} · <a href="mailto:${esc(c.email)}" style="color:${C.ink};">${esc(c.email)}</a>${c.preferredContact ? ` · prefers ${esc(c.preferredContact)}` : ''}</div>
        ${links.admin ? `<div style="margin-top:12px;"><a href="${esc(links.admin)}" style="${FONT}display:inline-block;background:#000000;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;padding:10px 16px;border-radius:6px;">Open in admin dashboard</a></div>` : ''}
      </div>
      ${record.edgeProfile.path ? `<div style="float:right;margin:0 0 8px 12px;text-align:center;">${edgeProfileSvg(record, 130)}<div style="${FONT}font-size:11px;color:${C.muted};">${esc(record.edgeProfile.name)}</div></div>` : ''}
      ${renderSections(sections)}
      <p style="${FONT}font-size:12px;color:${C.muted};border-top:1px solid ${C.line};padding-top:12px;">The full specification sheet is attached as a PDF. Dimensions are as supplied by the client and must be verified before fabrication.</p>
    </div>
  </div>
</body></html>`;
}

export function renderEmailText(record: SubmissionRecord, sections: SpecSection[], links: { admin?: string }): string {
  const lines: string[] = [
    'ARTIZIA COUNTERTOP STUDIO — NEW SPECIFICATION',
    `Reference: ${record.reference}`,
    links.admin ? `Admin: ${links.admin}` : '',
    '',
  ];
  for (const s of sections) {
    lines.push(s.title.toUpperCase(), '-'.repeat(s.title.length));
    for (const [l, v] of s.rows) lines.push(`${l}: ${v}`);
    for (const t of s.tables) {
      t.rows.forEach((row, i) => {
        lines.push(t.columns.map((c, ci) => `${c}: ${row[ci]}`).join(' | '));
        for (const n of t.footnotes?.[i] ?? []) lines.push(`   ${n}`);
      });
    }
    if (s.note) lines.push(`(${s.note})`);
    lines.push('');
  }
  return lines.filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n');
}
