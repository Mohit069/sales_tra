<?php
/**
 * The internal PDF specification sheet: port of server/services/pdf.ts (same layout, sizes and
 * colours), drawn with the small PDF writer in pdf.php.
 */
declare(strict_types=1);

namespace Countertop;

const PDF_COLORS = [
    'ink' => '#111111',
    'muted' => '#666666',
    'line' => '#e3e3e3',
    'band' => '#f4f4f4',
    'accent' => '#111111',
    'warn' => '#c2410c',
    'slab' => '#ebebeb',
];
const PDF_MARGIN = 44;
const PDF_BOTTOM = 60;

const PDF_REPLACEMENTS = ['″' => '"', '′' => "'", '≈' => '~', '→' => '->', '✓' => 'v', '…' => '...', "\u{202F}" => ' '];
const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';

function nfc(string $s): string
{
    if (class_exists(\Normalizer::class)) {
        $n = \Normalizer::normalize($s, \Normalizer::FORM_C);
        if (is_string($n)) return $n;
    }
    return $s;
}

/** Characters the built-in (WinAnsi) fonts can render; anything else becomes a stand-in. */
function to_win_ansi(string $input): string
{
    $out = '';
    foreach (mb_str_split(nfc($input)) as $ch) {
        if (isset(PDF_REPLACEMENTS[$ch])) { $out .= PDF_REPLACEMENTS[$ch]; continue; }
        $code = mb_ord($ch);
        if ($ch === "\n" || ($code >= 0x20 && $code <= 0x7e) || ($code >= 0xa0 && $code <= 0xff) || str_contains(WIN_ANSI_EXTRA, $ch)) $out .= $ch;
        else $out .= '?';
    }
    return $out;
}

/**
 * @param array $opts ['timeZone' => string, 'fontRegular' => ?string, 'fontBold' => ?string, 'logo' => ?string]
 * @return string PDF bytes
 */
function generate_spec_pdf(array $record, array $sections, array $opts): string
{
    $C = PDF_COLORS;
    $doc = new PdfDocument([
        'Title' => trim('Artizia Countertop Specification ' . ($record['reference'] ?? '')),
        'Author' => 'Artizia Countertop Studio',
        'Subject' => 'Specification for ' . $record['client']['fullName'],
    ], ['top' => PDF_MARGIN, 'left' => PDF_MARGIN, 'right' => PDF_MARGIN, 'bottom' => PDF_BOTTOM]);

    $regular = $opts['fontRegular'] ?? null;
    $bold = $opts['fontBold'] ?? null;
    $customFonts = $regular && is_file($regular);
    $REG = 'Body';
    $BOLD = 'Body-Bold';
    if ($customFonts) {
        $doc->registerFont($REG, $regular);
        $doc->registerFont($BOLD, $bold && is_file($bold) ? $bold : $regular);
    } else {
        $doc->registerFont($REG, null, 'Helvetica');
        $doc->registerFont($BOLD, null, 'Helvetica-Bold');
    }
    // With an embedded font, characters it has no glyph for become a readable stand-in.
    $T = function (string $s) use ($customFonts, $doc, $REG): string {
        if (!$customFonts) return to_win_ansi($s);
        $out = '';
        foreach (mb_str_split(nfc($s)) as $ch) {
            $out .= $ch === "\n" || $doc->fontHasGlyph($REG, mb_ord($ch)) ? $ch : (PDF_REPLACEMENTS[$ch] ?? '?');
        }
        return $out;
    };

    $left = PDF_MARGIN;
    $width = $doc->pageWidth - PDF_MARGIN * 2;
    $bottomLimit = fn () => $doc->pageHeight - PDF_BOTTOM;
    $ensureSpace = function (float $h) use ($doc, $bottomLimit): void {
        if ($doc->y + $h > $bottomLimit()) {
            $doc->addPage();
            $doc->y = PDF_MARGIN;
        }
    };

    // ------------------------------------------------------------------ Header
    $logoDrawn = false;
    if (!empty($opts['logo']) && is_file($opts['logo'])) {
        try {
            $doc->image($opts['logo'], $left, PDF_MARGIN + 2, 36);
            $logoDrawn = true;
        } catch (\Throwable) {
            // unreadable image: fall back to the text wordmark
        }
    }
    if (!$logoDrawn) {
        $doc->font($BOLD)->fontSize(22)->fillColor($C['ink'])->text('ARTIZIA', $left, PDF_MARGIN, ['characterSpacing' => 4, 'lineBreak' => false]);
        $doc->font($REG)->fontSize(7)->fillColor($C['muted'])->text('ENGINEERED QUARTZ SURFACES', $left, PDF_MARGIN + 30, ['characterSpacing' => 1.6, 'lineBreak' => false]);
    }
    $doc->font($BOLD)->fontSize(8)->fillColor($C['muted'])
        ->text('Countertop Specification Sheet', $left, PDF_MARGIN + 2, ['width' => $width, 'align' => 'right']);
    $doc->font($BOLD)->fontSize(15)->fillColor($C['ink'])->text($T($record['reference'] ?? 'DRAFT'), $left, PDF_MARGIN + 14, ['width' => $width, 'align' => 'right']);
    if (!empty($record['submittedAt'])) {
        $doc->font($REG)->fontSize(8.5)->fillColor($C['muted'])
            ->text($T('Submitted ' . format_date_time($record['submittedAt'], $opts['timeZone'] ?? 'UTC')), $left, PDF_MARGIN + 33, ['width' => $width, 'align' => 'right']);
    }
    $doc->moveTo($left, PDF_MARGIN + 50)->lineTo($left + $width, PDF_MARGIN + 50)->lineWidth(0.8)->strokeColor($C['ink'])->stroke();
    $doc->y = PDF_MARGIN + 62;

    // ------------------------------------------------------------------ Summary box
    $boxTop = $doc->y;
    $boxH = 112;
    $doc->roundedRect($left, $boxTop, $width, $boxH, 6)->fill($C['band']);
    $colW = ($width - 170) / 2;
    $summaryCol = function (float $x, array $items) use ($doc, $boxTop, $colW, $REG, $BOLD, $C, $T): void {
        $y = $boxTop + 12;
        foreach ($items as [$label, $value]) {
            $doc->font($REG)->fontSize(7)->fillColor($C['muted'])->text($T(js_upper($label)), $x, $y, ['width' => $colW - 10, 'characterSpacing' => 0.8]);
            $y += 9;
            $doc->font($BOLD)->fontSize(9.5)->fillColor($C['ink'])->text($T($value !== '' ? $value : '—'), $x, $y, ['width' => $colW - 10, 'height' => 12, 'ellipsis' => true, 'lineBreak' => false]);
            $y += 15;
        }
    };
    $client = $record['client'];
    $summaryCol($left + 14, [
        ['Client', $client['fullName'] . ($client['company'] ? " · {$client['company']}" : '')],
        ['Mobile', $client['mobile']['display']],
        ['Email', $client['email']],
        ['Location', implode(', ', array_filter([$client['city'], $client['country']['name']], fn ($v) => $v !== null && $v !== ''))],
    ]);
    $product = $record['product'];
    $summaryCol($left + 14 + $colW, [
        ['Product / colour', $product['name'] . ($product['code'] ? " ({$product['code']})" : '')],
        ['Thickness', $record['thickness']['display']],
        ['Pieces / cutouts', count($record['dimensions']['pieces']) . ' piece(s) · ' . ($record['cutouts']['required'] ? count($record['cutouts']['items']) . ' cutout(s)' : 'no cutouts')],
        ['Approx. total area', $record['dimensions']['totalAreaSqm'] !== null ? format_area($record['dimensions']['totalAreaSqm']) : '—'],
    ]);
    // Edge profile drawing
    $edgeX = $left + $width - 150;
    $doc->font($REG)->fontSize(7)->fillColor($C['muted'])->text('EDGE PROFILE', $edgeX, $boxTop + 12, ['width' => 136, 'align' => 'center', 'characterSpacing' => 0.8]);
    if (!empty($record['edgeProfile']['path'])) {
        $k = 1.15;
        $doc->save();
        $doc->translate($edgeX + (136 - 102 * $k) / 2, $boxTop + 28)->scale($k);
        $doc->path($record['edgeProfile']['path'])->lineWidth(1.6)->lineJoin('round')->fillAndStroke($C['slab'], $C['ink']);
        $doc->restore();
    } else {
        $doc->font($REG)->fontSize(20)->fillColor($C['accent'])->text('?', $edgeX, $boxTop + 44, ['width' => 136, 'align' => 'center']);
    }
    $edgeName = (string) ($record['edgeProfile']['name'] ?? '');
    $doc->font($BOLD)->fontSize(8.5)->fillColor($C['ink'])->text($T($edgeName !== '' ? $edgeName : '—'), $edgeX, $boxTop + 94, ['width' => 136, 'align' => 'center', 'height' => 12, 'ellipsis' => true]);
    $doc->y = $boxTop + $boxH + 18;

    // ------------------------------------------------------------------ Sections
    $sectionTitle = function (string $title) use ($doc, $ensureSpace, $left, $width, $BOLD, $C, $T): void {
        $ensureSpace(48);
        $doc->font($BOLD)->fontSize(10.5)->fillColor($C['ink'])->text($T($title), $left, $doc->y);
        $y = $doc->y + 3;
        $doc->moveTo($left, $y)->lineTo($left + $width, $y)->lineWidth(0.6)->strokeColor($C['ink'])->stroke();
        $doc->y = $y + 6;
    };

    $kvRows = function (array $rows) use ($doc, $ensureSpace, $left, $width, $REG, $C, $T): void {
        $labelW = 150;
        $valueW = $width - $labelW - 8;
        foreach ($rows as [$label, $value]) {
            $doc->font($REG)->fontSize(9);
            $lh = $doc->heightOfString($T($label), $labelW);
            $doc->font($REG)->fontSize(9.5);
            $vh = $doc->heightOfString($T($value), $valueW);
            $h = max($lh, $vh) + 8;
            $ensureSpace($h);
            $y = $doc->y;
            $doc->font($REG)->fontSize(9)->fillColor($C['muted'])->text($T($label), $left, $y + 4, ['width' => $labelW]);
            $doc->font($REG)->fontSize(9.5)->fillColor($C['ink'])->text($T($value), $left + $labelW + 8, $y + 4, ['width' => $valueW]);
            $doc->moveTo($left, $y + $h)->lineTo($left + $width, $y + $h)->lineWidth(0.4)->strokeColor($C['line'])->stroke();
            $doc->y = $y + $h;
        }
    };

    $columnWidths = [
        'Pieces' => [18, 104, 58, 84, 84, 28, 131],
        'Cutouts' => [16, 62, 64, 24, 58, 86, 65, 66, 66],
        'Files' => [190, 130, 117, 70],
    ];

    $table = function (array $t) use ($doc, $ensureSpace, $bottomLimit, $left, $width, $REG, $BOLD, $C, $T, $columnWidths): void {
        $cols = $t['columns'];
        $widths = isset($columnWidths[$t['title']]) && count($columnWidths[$t['title']]) === count($cols)
            ? $columnWidths[$t['title']]
            : array_fill(0, count($cols), $width / count($cols));
        $scale = $width / array_sum($widths);
        $ws = array_map(fn ($w) => $w * $scale, $widths);
        $fs = count($cols) > 7 ? 7.6 : 8.4;
        $pad = 4;

        $header = function () use ($doc, $ensureSpace, $left, $width, $BOLD, $C, $T, $cols, $ws, $fs, $pad): void {
            $doc->font($BOLD)->fontSize($fs - 0.6);
            $hh = max(array_map(fn ($c, $i) => $doc->heightOfString($T(js_upper($c)), $ws[$i] - $pad * 2), $cols, array_keys($cols))) + $pad * 2;
            $ensureSpace($hh + 24);
            $y = $doc->y;
            $doc->rect($left, $y, $width, $hh)->fill($C['band']);
            $x = $left;
            foreach ($cols as $i => $c) {
                $doc->font($BOLD)->fontSize($fs - 0.6)->fillColor($C['muted'])->text($T(js_upper($c)), $x + $pad, $y + $pad, ['width' => $ws[$i] - $pad * 2]);
                $x += $ws[$i];
            }
            $doc->y = $y + $hh;
        };

        $header();
        foreach ($t['rows'] as $ri => $row) {
            $doc->font($REG)->fontSize($fs);
            $rh = max(array_map(fn ($cell, $i) => $doc->heightOfString($T($cell), $ws[$i] - $pad * 2), $row, array_keys($row))) + $pad * 2;
            $notes = $t['footnotes'][$ri] ?? [];
            $doc->fontSize($fs - 0.4);
            $nh = 0;
            if ($notes) {
                foreach ($notes as $n) $nh += $doc->heightOfString($T($n), $width - $pad * 4);
                $nh += $pad * 2;
            }
            if ($doc->y + $rh + $nh > $bottomLimit()) {
                $doc->addPage();
                $doc->y = PDF_MARGIN;
                $header();
            }
            $y = $doc->y;
            $x = $left;
            foreach ($row as $i => $cell) {
                $doc->font($i === 1 ? $BOLD : $REG)->fontSize($fs)->fillColor($C['ink'])->text($T($cell), $x + $pad, $y + $pad, ['width' => $ws[$i] - $pad * 2]);
                $x += $ws[$i];
            }
            $ny = $y + $rh;
            foreach ($notes as $n) {
                $doc->font($REG)->fontSize($fs - 0.4)->fillColor(str_starts_with($n, 'Check:') ? $C['warn'] : $C['muted'])
                    ->text($T($n), $left + $pad * 2, $ny, ['width' => $width - $pad * 4]);
                $ny = $doc->y;
            }
            $end = $notes ? $ny + $pad : $y + $rh;
            $doc->moveTo($left, $end)->lineTo($left + $width, $end)->lineWidth(0.4)->strokeColor($C['line'])->stroke();
            $doc->y = $end;
        }
    };

    // ------------------------------------------------------------------ Cutout diagrams
    $drawSize = function (array $piece, float $w): array {
        $drawW = $w - 40;
        $drawH = min(max($drawW * ($piece['width']['mm'] / $piece['length']['mm']), 64), 100);
        return [$drawW, $drawH];
    };
    $diagramHeight = fn (array $piece, float $w) => 26 + $drawSize($piece, $w)[1] + 48;

    /** Small white label that "breaks" a dimension line, like on a technical drawing. */
    $tag = function (string $text, float $cx, float $cy) use ($doc, $BOLD, $C): void {
        $doc->font($BOLD)->fontSize(7.5);
        $tw = $doc->widthOfString($text) + 6;
        $doc->roundedRect($cx - $tw / 2, $cy - 5.5, $tw, 11, 2)->fillAndStroke('#ffffff', $C['accent']);
        $doc->fillColor($C['accent'])->text($text, $cx - $tw / 2, $cy - 3.6, ['width' => $tw, 'align' => 'center', 'lineBreak' => false]);
    };

    $cutoutDiagram = function (array $ct, array $piece, float $x0, float $y0, float $w) use ($doc, $drawSize, $tag, $REG, $BOLD, $C, $T): void {
        $L = $piece['length']['mm'];
        $D = $piece['width']['mm'];
        $doc->font($BOLD)->fontSize(8.5)->fillColor($C['ink'])
            ->text($T("Cutout {$ct['index']} — {$ct['typeLabel']} in {$piece['name']}"), $x0, $y0, ['width' => $w, 'height' => 11, 'ellipsis' => true, 'lineBreak' => false]);
        [$drawW, $drawH] = $drawSize($piece, $w);
        $rx = $x0 + 18;
        $ry = $y0 + 26;
        $sx = $drawW / $L;
        $sy = $drawH / $D;
        $bottom = $ry + $drawH;
        $doc->font($REG)->fontSize(6.3)->fillColor($C['muted'])->text('BACK (WALL SIDE)', $rx, $ry - 8.5, ['width' => $drawW, 'align' => 'center', 'characterSpacing' => 0.6]);
        $doc->rect($rx, $ry, $drawW, $drawH)->lineWidth(1)->fillAndStroke($C['slab'], $C['ink']);
        $doc->moveTo($rx, $bottom)->lineTo($rx + $drawW, $bottom)->lineWidth(2.2)->strokeColor($C['ink'])->stroke();
        $doc->save();
        $doc->rotate(-90, [$rx + $drawW + 10, $ry + $drawH / 2]);
        $doc->font($REG)->fontSize(6.3)->fillColor($C['muted'])->text($T('DEPTH ' . format_mm($D)), $rx + $drawW + 10 - 50, $ry + $drawH / 2 - 3, ['width' => 100, 'align' => 'center', 'characterSpacing' => 0.4]);
        $doc->restore();

        $cl = $ct['diameter'] ? $ct['diameter']['mm'] : $ct['length']['mm'];
        $cw = $ct['diameter'] ? $ct['diameter']['mm'] : $ct['width']['mm'];
        $X = $ct['x']['mm'];
        $Y = $ct['y']['mm'];
        $centred = $ct['reference'] === 'centre';
        $round = $ct['shape'] === 'circular' || $ct['shape'] === 'oval';
        // Keep tiny cutouts (e.g. tap holes) visible.
        $wPx = max($cl * $sx, $round ? 9 : 10);
        $hPx = max($cw * $sy, $round ? 9 : 10);
        $px = $rx + $X * $sx;
        $py = $bottom - $Y * $sy;
        $boxLeft = $centred ? $px - $wPx / 2 : $px;
        $boxTop = $centred ? $py - $hPx / 2 : $py - $hPx;
        $doc->save();
        $doc->rect($rx, $ry, $drawW, $drawH)->clip();
        if ($round) $doc->ellipse($boxLeft + $wPx / 2, $boxTop + $hPx / 2, $wPx / 2, $hPx / 2);
        else $doc->rect($boxLeft, $boxTop, $wPx, $hPx);
        $doc->lineWidth(1)->fillAndStroke('#ffffff', $C['accent']);
        // X: from the left edge to the reference point. Y: from the front edge to the reference point.
        $doc->moveTo($rx, $py)->lineTo($px, $py)->lineWidth(0.8)->dash(2.5, 2)->strokeColor($C['accent'])->stroke()->undash();
        $doc->moveTo($px, $bottom)->lineTo($px, $py)->lineWidth(0.8)->dash(2.5, 2)->strokeColor($C['accent'])->stroke()->undash();
        $doc->circle($px, $py, 2.6)->fill($C['ink']);
        $doc->restore();

        // Letter tags sit on the lines; when a line is too short they move outside the countertop.
        if ($px - $rx >= 18) $tag('X', $rx + 9, $py);
        else $tag('X', $rx - 9, $py);
        if ($bottom - $py >= 16) $tag('Y', $px, $bottom - 8);
        else $tag('Y', $px, $bottom + 8);

        $doc->font($REG)->fontSize(6.3)->fillColor($C['muted'])
            ->text($T('FRONT EDGE · LENGTH ' . format_mm($L)), $rx, $bottom + 17, ['width' => $drawW, 'align' => 'center', 'characterSpacing' => 0.4]);
        $refWord = $centred ? 'centre' : 'front-left corner';
        $size = $ct['diameter'] ? "Ø {$ct['diameter']['display']}" : "{$ct['length']['display']} × {$ct['width']['display']}";
        $doc->fontSize(7.2)->richText([
            [$T("X {$ct['x']['display']}  ·  Y {$ct['y']['display']}"), $BOLD, $C['ink']],
            [$T("  (to the $refWord of the cutout) · Size $size"), $REG, $C['muted']],
        ], $x0, $bottom + 28, $w);
    };

    $drawCutoutDiagrams = function () use ($record, $doc, $ensureSpace, $sectionTitle, $diagramHeight, $cutoutDiagram, $left, $width): void {
        $drawable = [];
        foreach ($record['cutouts']['items'] as $ct) {
            $piece = $ct['pieceIndex'] ? ($record['dimensions']['pieces'][$ct['pieceIndex'] - 1] ?? null) : null;
            if (pdf_cutout_drawable($ct, $piece)) $drawable[] = [$ct, $piece];
        }
        if (!$drawable) return;
        $sectionTitle('Cutout Position Diagrams (top view, not to scale)');
        $cellW = ($width - 20) / 2;
        for ($i = 0; $i < count($drawable); $i += 2) {
            $row = array_slice($drawable, $i, 2);
            $rowH = max(array_map(fn ($d) => $diagramHeight($d[1], $cellW), $row)) + 14;
            $ensureSpace($rowH);
            $y0 = $doc->y;
            foreach ($row as $col => [$ct, $piece]) $cutoutDiagram($ct, $piece, $left + $col * ($cellW + 20), $y0, $cellW);
            $doc->y = $y0 + $rowH;
        }
        $doc->y += 4;
    };

    foreach ($sections as $section) {
        if ($section['id'] === 'submission') continue;
        // Keep a section title together with its first rows / table header.
        $ensureSpace(min(48 + count($section['rows']) * 21 + (count($section['tables']) ? 70 : 0), 320));
        $sectionTitle($section['title']);
        if ($section['rows']) $kvRows($section['rows']);
        foreach ($section['tables'] as $t) $table($t);
        if (!empty($section['note'])) {
            $ensureSpace(16);
            $doc->font($REG)->fontSize(8)->fillColor($C['muted'])->text($T($section['note']), $left, $doc->y + 4, ['width' => $width]);
        }
        $doc->y += 14;

        if ($section['id'] === 'cutouts' && $record['cutouts']['required']) $drawCutoutDiagrams();
    }

    // ------------------------------------------------------------------ Footer on every page
    $count = $doc->pageCount();
    for ($i = 0; $i < $count; $i++) {
        $doc->switchToPage($i);
        $fy = $doc->pageHeight - 38;
        $doc->moveTo($left, $fy - 6)->lineTo($left + $width, $fy - 6)->lineWidth(0.4)->strokeColor($C['line'])->stroke();
        $doc->font($REG)->fontSize(7)->fillColor($C['muted'])
            ->text($T('Artizia Countertop Studio · ' . ($record['reference'] ?? 'Draft') . ' · Dimensions as supplied by the client — verify on site before fabrication.'), $left, $fy, ['width' => $width - 60, 'lineBreak' => false]);
        $doc->text('Page ' . ($i + 1) . " of $count", $left, $fy, ['width' => $width, 'align' => 'right', 'lineBreak' => false]);
    }

    return $doc->output();
}

function pdf_cutout_drawable(array $ct, ?array $piece): bool
{
    if (!$piece || $piece['shape'] !== 'rectangular' || empty($piece['length']['mm']) || empty($piece['width']['mm'])) return false;
    if ($ct['reference'] === 'drawing' || $ct['shape'] === 'custom') return false;
    if (empty($ct['x']) || $ct['x']['mm'] === null || empty($ct['y']) || $ct['y']['mm'] === null) return false;
    if (!empty($ct['diameter'])) return $ct['diameter']['mm'] !== null;
    return !empty($ct['length']['mm']) && !empty($ct['width']['mm']);
}
