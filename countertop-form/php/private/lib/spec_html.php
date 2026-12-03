<?php
/**
 * Renders spec sections as HTML with inline styles (email clients and the admin dashboard):
 * port of server/services/specHtml.ts, producing the same markup.
 */
declare(strict_types=1);

namespace Countertop;

const HTML_C = [
    'ink' => '#111111',
    'muted' => '#6b6b6b',
    'line' => '#e6e6e6',
    'band' => '#f5f5f5',
    'accent' => '#111111',
    'warn' => '#c2410c',
];

/** Open Sans where available; most email clients fall back to Arial. */
const HTML_FONT = "font-family:openSans,'openSans Fallback','Open Sans',Arial,sans-serif;";

function nl2br_esc(string $s): string
{
    return str_replace("\n", '<br>', esc($s));
}

function render_sections(array $sections): string
{
    $C = HTML_C;
    $F = HTML_FONT;
    $out = '';
    foreach ($sections as $section) {
        $rows = '';
        foreach ($section['rows'] as [$label, $value]) {
            $rows .= "
      <tr>
        <td style=\"{$F}padding:7px 12px 7px 0;color:{$C['muted']};font-size:13px;vertical-align:top;width:38%;border-bottom:1px solid {$C['line']};\">" . esc($label) . "</td>
        <td style=\"{$F}padding:7px 0;color:{$C['ink']};font-size:14px;vertical-align:top;border-bottom:1px solid {$C['line']};\">" . nl2br_esc($value) . "</td>
      </tr>";
        }

        $tables = '';
        foreach ($section['tables'] as $table) {
            $head = '';
            foreach ($table['columns'] as $col) {
                $head .= "<th style=\"{$F}text-align:left;padding:7px 8px;background:{$C['band']};color:{$C['muted']};font-size:12px;font-weight:600;border-bottom:1px solid {$C['line']};\">" . esc($col) . '</th>';
            }
            $body = '';
            foreach ($table['rows'] as $ri => $row) {
                $cells = '';
                foreach ($row as $cell) {
                    $cells .= "<td style=\"{$F}padding:8px;font-size:13px;color:{$C['ink']};vertical-align:top;border-bottom:1px solid {$C['line']};\">" . esc($cell) . '</td>';
                }
                $notes = $table['footnotes'][$ri] ?? [];
                $noteRow = '';
                if ($notes) {
                    $divs = '';
                    foreach ($notes as $n) {
                        $divs .= '<div style="color:' . (str_starts_with($n, 'Check:') ? $C['warn'] : $C['muted']) . ';">' . nl2br_esc($n) . '</div>';
                    }
                    $noteRow = '<tr><td colspan="' . count($row) . "\" style=\"{$F}padding:2px 8px 10px;font-size:12px;border-bottom:1px solid {$C['line']};\">$divs</td></tr>";
                }
                $body .= "<tr>$cells</tr>$noteRow";
            }
            $tables .= "<div style=\"overflow-x:auto;margin-top:10px;\"><table role=\"presentation\" cellspacing=\"0\" cellpadding=\"0\" style=\"border-collapse:collapse;width:100%;min-width:520px;\"><thead><tr>$head</tr></thead><tbody>$body</tbody></table></div>";
        }

        $note = !empty($section['note']) ? "<p style=\"{$F}margin:8px 0 0;color:{$C['muted']};font-size:12px;\">" . esc($section['note']) . '</p>' : '';
        $rowsTable = $rows !== '' ? "<table role=\"presentation\" cellspacing=\"0\" cellpadding=\"0\" style=\"border-collapse:collapse;width:100%;\">$rows</table>" : '';

        $out .= "
      <div style=\"margin:0 0 26px;\">
        <h2 style=\"{$F}margin:0 0 8px;padding-bottom:6px;font-size:15px;color:{$C['ink']};font-weight:700;border-bottom:1px solid {$C['ink']};\">" . esc($section['title']) . "</h2>
        $rowsTable
        $tables
        $note
      </div>";
    }
    return $out;
}

/** Inline SVG of the chosen edge profile (safe: path data comes from server-side config). */
function edge_profile_svg(array $record, int $width = 150): string
{
    $path = $record['edgeProfile']['path'] ?? null;
    if (!$path || !preg_match('/^[MLHVCZmlhvcz0-9.\s,-]+$/D', $path)) return '';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -3 108 62" width="' . $width . '" height="' . js_math_round($width * 0.574)
        . '" role="img" aria-label="' . esc($record['edgeProfile']['name']) . '"><path d="' . $path . '" fill="#ebebeb" stroke="' . HTML_C['ink'] . '" stroke-width="2" stroke-linejoin="round"/></svg>';
}

function render_email_html(array $record, array $sections, array $links): string
{
    $C = HTML_C;
    $F = HTML_FONT;
    $c = $record['client'];
    $admin = $links['admin'] ?? '';
    $adminBlock = $admin !== '' ? "<div style=\"margin-top:12px;\"><a href=\"" . esc($admin) . "\" style=\"{$F}display:inline-block;background:#000000;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;padding:10px 16px;border-radius:6px;\">Open in admin dashboard</a></div>" : '';
    $edge = !empty($record['edgeProfile']['path'])
        ? '<div style="float:right;margin:0 0 8px 12px;text-align:center;">' . edge_profile_svg($record, 130) . "<div style=\"{$F}font-size:11px;color:{$C['muted']};\">" . esc($record['edgeProfile']['name']) . '</div></div>'
        : '';
    return '<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' . esc($record['reference']) . '</title></head>
<body style="margin:0;padding:0;background:#ffffff;">
  <div style="max-width:760px;margin:0 auto;padding:24px 16px;">
    <div style="background:#ffffff;border:1px solid ' . $C['line'] . ';border-radius:10px;padding:28px 28px 8px;">
      <div style="' . $F . 'font-size:22px;font-weight:700;letter-spacing:.2em;color:' . $C['ink'] . ';">ARTIZIA</div>
      <div style="' . $F . 'font-size:13px;font-weight:600;color:' . $C['muted'] . ';margin-top:2px;">Countertop Studio · New specification</div>
      <div style="margin:20px 0 24px;padding:14px 16px;background:' . $C['band'] . ';border-radius:8px;">
        <div style="' . $F . 'font-size:13px;color:' . $C['muted'] . ';">Reference</div>
        <div style="' . $F . 'font-size:20px;font-weight:600;color:' . $C['ink'] . ';letter-spacing:.04em;">' . esc($record['reference']) . '</div>
        <div style="' . $F . 'font-size:14px;color:' . $C['ink'] . ';margin-top:6px;">' . esc($c['fullName']) . ($c['company'] ? ' · ' . esc($c['company']) : '') . ' — ' . esc($c['city']) . ', ' . esc($c['country']['name']) . '</div>
        <div style="' . $F . 'font-size:14px;color:' . $C['ink'] . ';margin-top:2px;">' . esc($c['mobile']['display']) . ' · <a href="mailto:' . esc($c['email']) . '" style="color:' . $C['ink'] . ';">' . esc($c['email']) . '</a>' . ($c['preferredContact'] ? ' · prefers ' . esc($c['preferredContact']) : '') . '</div>
        ' . $adminBlock . '
      </div>
      ' . $edge . '
      ' . render_sections($sections) . '
      <p style="' . $F . 'font-size:12px;color:' . $C['muted'] . ';border-top:1px solid ' . $C['line'] . ';padding-top:12px;">The full specification sheet is attached as a PDF. Dimensions are as supplied by the client and must be verified before fabrication.</p>
    </div>
  </div>
</body></html>';
}

function render_email_text(array $record, array $sections, array $links): string
{
    $admin = $links['admin'] ?? '';
    $lines = [
        'ARTIZIA COUNTERTOP STUDIO — NEW SPECIFICATION',
        'Reference: ' . ($record['reference'] ?? 'null'),
        $admin !== '' ? "Admin: $admin" : '',
        '',
    ];
    foreach ($sections as $s) {
        $lines[] = js_upper($s['title']);
        $lines[] = str_repeat('-', js_len($s['title']));
        foreach ($s['rows'] as [$l, $v]) $lines[] = "$l: $v";
        foreach ($s['tables'] as $t) {
            foreach ($t['rows'] as $i => $row) {
                $parts = [];
                foreach ($t['columns'] as $ci => $col) $parts[] = "$col: " . ($row[$ci] ?? 'undefined');
                $lines[] = implode(' | ', $parts);
                foreach ($t['footnotes'][$i] ?? [] as $n) $lines[] = "   $n";
            }
        }
        if (!empty($s['note'])) $lines[] = "({$s['note']})";
        $lines[] = '';
    }
    $out = [];
    foreach ($lines as $i => $l) {
        if ($l === '' && $i > 0 && $lines[$i - 1] === '') continue;
        $out[] = $l;
    }
    return implode("\n", $out);
}
