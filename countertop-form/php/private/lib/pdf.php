<?php
/**
 * A small PDF writer for the specification sheet, with no third-party code.
 * It offers the subset of PDFKit's drawing model that server/services/pdf.ts uses (top-left
 * coordinates in points, text with wrapping/alignment/ellipsis, paths, SVG path data, clipping,
 * transforms, dashes, PNG images), and embeds TrueType fonts (Open Sans) as subsets with
 * Unicode text extraction support.
 */
declare(strict_types=1);

namespace Countertop;

const KAPPA = 0.5522847498307936; // 4 * (sqrt(2) - 1) / 3

// ====================================================================== TrueType font

final class TtfFont
{
    public string $data;
    /** @var array<string,array{0:int,1:int}> tag => [offset, length] */
    public array $tables = [];
    public int $unitsPerEm;
    public int $ascender;
    public int $descender;
    public int $lineGap;
    public array $bbox;
    public int $capHeight;
    public float $italicAngle;
    public string $psName;
    public int $numGlyphs;
    public bool $locLong;
    private int $numberOfHMetrics;
    /** @var array<int,int> */
    private array $cmap = [];
    /** @var array<int,int> */
    private array $advances = [];

    public function __construct(string $file)
    {
        $data = @file_get_contents($file);
        if ($data === false || strlen($data) < 12) throw new \RuntimeException("Cannot read font $file");
        $this->data = $data;
        $numTables = $this->u16(4);
        for ($i = 0; $i < $numTables; $i++) {
            $p = 12 + $i * 16;
            $this->tables[substr($data, $p, 4)] = [$this->u32($p + 8), $this->u32($p + 12)];
        }
        foreach (['head', 'hhea', 'maxp', 'hmtx', 'cmap', 'loca', 'glyf'] as $t) {
            if (!isset($this->tables[$t])) throw new \RuntimeException("Font $file has no $t table (only TrueType outlines are supported).");
        }
        $head = $this->tables['head'][0];
        $this->unitsPerEm = $this->u16($head + 18);
        $this->bbox = [$this->i16($head + 36), $this->i16($head + 38), $this->i16($head + 40), $this->i16($head + 42)];
        $this->locLong = $this->i16($head + 50) === 1;
        $hhea = $this->tables['hhea'][0];
        $this->ascender = $this->i16($hhea + 4);
        $this->descender = $this->i16($hhea + 6);
        $this->lineGap = $this->i16($hhea + 8);
        $this->numberOfHMetrics = $this->u16($hhea + 34);
        $this->numGlyphs = $this->u16($this->tables['maxp'][0] + 4);
        $this->capHeight = $this->ascender;
        if (isset($this->tables['OS/2'])) {
            $os2 = $this->tables['OS/2'][0];
            if ($this->u16($os2) >= 2 && $this->tables['OS/2'][1] >= 90) $this->capHeight = $this->i16($os2 + 88);
        }
        $this->italicAngle = isset($this->tables['post']) ? $this->i32($this->tables['post'][0] + 4) / 65536 : 0.0;
        $this->psName = $this->readPsName() ?? preg_replace('/[^A-Za-z0-9-]/', '', pathinfo($file, PATHINFO_FILENAME));
        $this->readHmtx();
        $this->readCmap();
    }

    public function u16(int $p): int { return (ord($this->data[$p]) << 8) | ord($this->data[$p + 1]); }
    public function i16(int $p): int { $v = $this->u16($p); return $v >= 0x8000 ? $v - 0x10000 : $v; }
    public function u32(int $p): int { return unpack('N', $this->data, $p)[1]; }
    public function i32(int $p): int { $v = $this->u32($p); return $v >= 0x80000000 ? $v - 0x100000000 : $v; }

    private function readPsName(): ?string
    {
        if (!isset($this->tables['name'])) return null;
        [$off] = $this->tables['name'];
        $count = $this->u16($off + 2);
        $strings = $off + $this->u16($off + 4);
        for ($i = 0; $i < $count; $i++) {
            $r = $off + 6 + $i * 12;
            if ($this->u16($r + 6) !== 6) continue;
            $raw = substr($this->data, $strings + $this->u16($r + 10), $this->u16($r + 8));
            $platform = $this->u16($r);
            $name = $platform === 3 || $platform === 0 ? mb_convert_encoding($raw, 'UTF-8', 'UTF-16BE') : $raw;
            $name = preg_replace('/[^A-Za-z0-9-]/', '', $name);
            if ($name !== '') return $name;
        }
        return null;
    }

    private function readHmtx(): void
    {
        [$off] = $this->tables['hmtx'];
        $last = 0;
        for ($g = 0; $g < $this->numberOfHMetrics; $g++) {
            $last = $this->u16($off + $g * 4);
            $this->advances[$g] = $last;
        }
        for ($g = $this->numberOfHMetrics; $g < $this->numGlyphs; $g++) $this->advances[$g] = $last;
    }

    private function readCmap(): void
    {
        [$off] = $this->tables['cmap'];
        $n = $this->u16($off + 2);
        $best4 = null;
        $best12 = null;
        for ($i = 0; $i < $n; $i++) {
            $r = $off + 4 + $i * 8;
            $platform = $this->u16($r);
            $encoding = $this->u16($r + 2);
            $sub = $off + $this->u32($r + 4);
            $format = $this->u16($sub);
            if ($format === 12 && ($platform === 3 && $encoding === 10 || $platform === 0)) $best12 ??= $sub;
            if ($format === 4 && ($platform === 3 && $encoding === 1 || $platform === 0)) $best4 ??= $sub;
        }
        if ($best12 !== null) {
            $groups = $this->u32($best12 + 12);
            for ($i = 0; $i < $groups; $i++) {
                $g = $best12 + 16 + $i * 12;
                $start = $this->u32($g);
                $end = $this->u32($g + 4);
                $gid = $this->u32($g + 8);
                for ($c = $start; $c <= $end && $c <= 0x10FFFF; $c++) $this->cmap[$c] = $gid + ($c - $start);
            }
            return;
        }
        if ($best4 === null) throw new \RuntimeException('Font has no usable Unicode cmap.');
        $segX2 = $this->u16($best4 + 6);
        $ends = $best4 + 14;
        $starts = $ends + $segX2 + 2;
        $deltas = $starts + $segX2;
        $ranges = $deltas + $segX2;
        for ($s = 0; $s < $segX2 / 2; $s++) {
            $end = $this->u16($ends + $s * 2);
            $start = $this->u16($starts + $s * 2);
            $delta = $this->i16($deltas + $s * 2);
            $rangeOffset = $this->u16($ranges + $s * 2);
            for ($c = $start; $c <= $end && $c !== 0xFFFF; $c++) {
                if ($rangeOffset === 0) {
                    $gid = ($c + $delta) & 0xFFFF;
                } else {
                    $addr = $ranges + $s * 2 + $rangeOffset + 2 * ($c - $start);
                    $gid = $this->u16($addr);
                    if ($gid !== 0) $gid = ($gid + $delta) & 0xFFFF;
                }
                if ($gid !== 0) $this->cmap[$c] = $gid;
            }
        }
    }

    public function glyphFor(int $codePoint): int
    {
        return $this->cmap[$codePoint] ?? 0;
    }

    public function hasGlyph(int $codePoint): bool
    {
        return isset($this->cmap[$codePoint]);
    }

    /** Advance width in 1/1000 em. */
    public function advance1000(int $gid): float
    {
        return ($this->advances[$gid] ?? 0) * 1000 / $this->unitsPerEm;
    }

    /** Builds a font program with only the given glyphs (glyph ids keep their numbers). */
    public function subset(array $usedGids): string
    {
        $keep = [0 => true];
        foreach ($usedGids as $g) $keep[$g] = true;
        [$locaOff] = $this->tables['loca'];
        [$glyfOff] = $this->tables['glyf'];
        $glyphRange = function (int $g) use ($locaOff): array {
            if ($this->locLong) return [$this->u32($locaOff + $g * 4), $this->u32($locaOff + $g * 4 + 4)];
            return [$this->u16($locaOff + $g * 2) * 2, $this->u16($locaOff + $g * 2 + 2) * 2];
        };
        // Composite glyphs pull in their components.
        $queue = array_keys($keep);
        while ($queue) {
            $g = array_pop($queue);
            if ($g >= $this->numGlyphs) continue;
            [$a, $b] = $glyphRange($g);
            if ($b - $a < 10 || $this->i16($glyfOff + $a) >= 0) continue;
            $p = $glyfOff + $a + 10;
            do {
                $flags = $this->u16($p);
                $component = $this->u16($p + 2);
                if (!isset($keep[$component])) {
                    $keep[$component] = true;
                    $queue[] = $component;
                }
                $p += 4 + (($flags & 0x0001) ? 4 : 2);
                if ($flags & 0x0008) $p += 2;
                elseif ($flags & 0x0040) $p += 4;
                elseif ($flags & 0x0080) $p += 8;
            } while ($flags & 0x0020);
        }
        $glyf = '';
        $loca = [];
        for ($g = 0; $g < $this->numGlyphs; $g++) {
            $loca[] = strlen($glyf);
            if (!isset($keep[$g])) continue;
            [$a, $b] = $glyphRange($g);
            if ($b > $a) {
                $glyf .= substr($this->data, $glyfOff + $a, $b - $a);
                while (strlen($glyf) % 4) $glyf .= "\0";
            }
        }
        $loca[] = strlen($glyf);
        $tables = [
            'glyf' => $glyf,
            'loca' => pack('N*', ...$loca),
        ];
        $head = substr($this->data, $this->tables['head'][0], $this->tables['head'][1]);
        $head = substr_replace($head, "\0\0\0\0", 8, 4);   // checkSumAdjustment
        $head = substr_replace($head, "\0\1", 50, 2);      // indexToLocFormat = long
        $tables['head'] = $head;
        foreach (['hhea', 'maxp', 'hmtx', 'cvt ', 'fpgm', 'prep'] as $t) {
            if (isset($this->tables[$t])) $tables[$t] = substr($this->data, $this->tables[$t][0], $this->tables[$t][1]);
        }
        ksort($tables, SORT_STRING);
        $n = count($tables);
        $pow = 1;
        $log = 0;
        while ($pow * 2 <= $n) { $pow *= 2; $log++; }
        $out = pack('Nnnnn', 0x00010000, $n, $pow * 16, $log, $n * 16 - $pow * 16);
        $offset = 12 + 16 * $n;
        $body = '';
        foreach ($tables as $tag => $content) {
            $out .= $tag . pack('NNN', self::checksum($content), $offset + strlen($body), strlen($content));
            $body .= $content;
            while (strlen($body) % 4) $body .= "\0";
        }
        return $out . $body;
    }

    private static function checksum(string $s): int
    {
        while (strlen($s) % 4) $s .= "\0";
        $sum = 0;
        foreach (unpack('N*', $s) as $w) $sum = ($sum + $w) & 0xFFFFFFFF;
        return $sum;
    }
}

// ====================================================================== Fonts used in a document

final class PdfFont
{
    /** @var array<int,int> gid => code point (for ToUnicode) */
    public array $used = [];
    public int $objectId = 0;

    public function __construct(public readonly string $key, public readonly ?TtfFont $ttf, public readonly string $builtin = '')
    {
    }

    /** Width of a string in points. */
    public function width(string $text, float $size, float $charSpacing = 0): float
    {
        if ($text === '') return 0.0;
        $w = 0.0;
        $count = 0;
        foreach (mb_str_split($text) as $ch) {
            $w += $this->charAdvance($ch);
            $count += strlen(mb_convert_encoding($ch, 'UTF-16LE', 'UTF-8')) / 2;
        }
        return $w * $size / 1000 + $charSpacing * max(0, $count - 1);
    }

    private function charAdvance(string $ch): float
    {
        if ($this->ttf !== null) return $this->ttf->advance1000($this->ttf->glyphFor(mb_ord($ch)));
        return helvetica_width($ch, $this->builtin);
    }

    public function ascender(): float
    {
        return $this->ttf ? $this->ttf->ascender * 1000 / $this->ttf->unitsPerEm : ($this->builtin === 'Helvetica-Bold' ? 718 : 718);
    }

    public function descender(): float
    {
        return $this->ttf ? $this->ttf->descender * 1000 / $this->ttf->unitsPerEm : -207;
    }

    /** PDFKit's lineHeight(size, includeGap = true). */
    public function lineHeight(float $size): float
    {
        if ($this->ttf) {
            $gap = $this->ttf->lineGap * 1000 / $this->ttf->unitsPerEm;
            return ($this->ascender() + $gap - $this->descender()) / 1000 * $size;
        }
        return (718 + 231 + 207) / 1000 * $size; // Helvetica AFM: ascender 718, descender -207, lineGap 231
    }

    /** Encodes text for a show-text operator. */
    public function encode(string $text): string
    {
        if ($this->ttf === null) {
            $bytes = mb_convert_encoding($text, 'Windows-1252', 'UTF-8');
            return '(' . strtr($bytes, ['\\' => '\\\\', '(' => '\\(', ')' => '\\)', "\r" => '\\r', "\n" => '\\n']) . ')';
        }
        $hex = '';
        foreach (mb_str_split($text) as $ch) {
            $cp = mb_ord($ch);
            $gid = $this->ttf->glyphFor($cp);
            $this->used[$gid] ??= $cp;
            $hex .= sprintf('%04X', $gid);
        }
        return "<$hex>";
    }
}

/** Approximate Helvetica widths (only used when no TrueType font is available). */
function helvetica_width(string $ch, string $font): float
{
    static $narrow = "ijlI.,:;'!|ft[]()/\\ ";
    static $wide = 'mwMW@%';
    if (str_contains($narrow, $ch)) return 278;
    if (str_contains($wide, $ch)) return 833;
    if (ctype_upper($ch)) return $font === 'Helvetica-Bold' ? 722 : 667;
    if (ctype_digit($ch)) return 556;
    return $font === 'Helvetica-Bold' ? 611 : 556;
}

// ====================================================================== Document

final class PdfDocument
{
    public const A4 = [595.28, 841.89];
    public float $x = 0;
    public float $y = 0;
    public float $pageWidth;
    public float $pageHeight;
    public array $margins;

    /** @var list<string> */
    private array $pages = [];
    private int $page = -1;
    /** @var array<string,PdfFont> */
    private array $fonts = [];
    private ?PdfFont $font = null;
    private float $fontSize = 12;
    private string $fillHex = '#000000';
    /** @var array<string,array> */
    private array $images = [];
    private array $info;

    public function __construct(array $info = [], array $margins = ['top' => 72, 'left' => 72, 'right' => 72, 'bottom' => 72])
    {
        [$this->pageWidth, $this->pageHeight] = self::A4;
        $this->margins = $margins;
        $this->info = $info;
        $this->addPage();
    }

    // ------------------------------------------------------------------ pages

    public function addPage(): void
    {
        $this->pages[] = '';
        $this->page = count($this->pages) - 1;
        // Flip the y axis so (0,0) is the top-left corner, as in PDFKit.
        $this->out(sprintf('1 0 0 -1 0 %s cm', self::n($this->pageHeight)));
        $this->x = $this->margins['left'];
        $this->y = $this->margins['top'];
        if ($this->font) $this->fillColor($this->fillHex);
    }

    public function pageCount(): int
    {
        return count($this->pages);
    }

    public function switchToPage(int $index): void
    {
        $this->page = $index;
    }

    private function out(string $op): void
    {
        $this->pages[$this->page] .= $op . "\n";
    }

    public static function n(float $v): string
    {
        if (abs($v) < 0.00005) return '0';
        $s = number_format($v, 4, '.', '');
        $s = rtrim(rtrim($s, '0'), '.');
        return $s === '-0' ? '0' : $s;
    }

    private static function rgb(string $hex): string
    {
        $hex = ltrim($hex, '#');
        if (strlen($hex) === 3) $hex = $hex[0] . $hex[0] . $hex[1] . $hex[1] . $hex[2] . $hex[2];
        $r = hexdec(substr($hex, 0, 2)) / 255;
        $g = hexdec(substr($hex, 2, 2)) / 255;
        $b = hexdec(substr($hex, 4, 2)) / 255;
        return self::n($r) . ' ' . self::n($g) . ' ' . self::n($b);
    }

    // ------------------------------------------------------------------ fonts and text

    public function registerFont(string $name, ?string $ttfFile, string $builtin = 'Helvetica'): void
    {
        $ttf = null;
        if ($ttfFile !== null && $ttfFile !== '' && is_file($ttfFile)) $ttf = new TtfFont($ttfFile);
        $this->fonts[$name] = new PdfFont('F' . (count($this->fonts) + 1), $ttf, $builtin);
    }

    public function hasEmbeddedFont(string $name): bool
    {
        return isset($this->fonts[$name]) && $this->fonts[$name]->ttf !== null;
    }

    public function fontHasGlyph(string $name, int $codePoint): bool
    {
        $f = $this->fonts[$name] ?? null;
        return $f !== null && $f->ttf !== null && $f->ttf->hasGlyph($codePoint);
    }

    public function font(string $name, ?float $size = null): self
    {
        $this->font = $this->fonts[$name] ?? throw new \RuntimeException("Unknown font $name");
        if ($size !== null) $this->fontSize = $size;
        return $this;
    }

    public function fontSize(float $size): self
    {
        $this->fontSize = $size;
        return $this;
    }

    public function fillColor(string $hex): self
    {
        $this->fillHex = $hex;
        $this->out(self::rgb($hex) . ' rg');
        return $this;
    }

    public function strokeColor(string $hex): self
    {
        $this->out(self::rgb($hex) . ' RG');
        return $this;
    }

    public function currentLineHeight(): float
    {
        return $this->font->lineHeight($this->fontSize);
    }

    public function widthOfString(string $text, float $characterSpacing = 0): float
    {
        return $this->font->width($text, $this->fontSize, $characterSpacing);
    }

    /** Wraps text into lines that fit $width (null = no wrapping). */
    public function wrap(string $text, ?float $width, float $cs = 0): array
    {
        $lines = [];
        foreach (explode("\n", str_replace("\r\n", "\n", $text)) as $para) {
            if ($width === null) {
                $lines[] = $para;
                continue;
            }
            // Break opportunities: after spaces, hyphens, slashes and dashes.
            preg_match_all('/[^\s\-\/—–]*(?:[\-\/—–]+|\s+|$)/u', $para, $m);
            $tokens = array_values(array_filter($m[0], fn ($t) => $t !== ''));
            if (!$tokens) {
                $lines[] = '';
                continue;
            }
            $line = '';
            foreach ($tokens as $token) {
                $candidate = $line . $token;
                if ($line === '' || $this->widthOfString(rtrim($candidate), $cs) <= $width + 0.001) {
                    if ($line === '' && $this->widthOfString(rtrim($token), $cs) > $width + 0.001) {
                        // A single word longer than the line: break it by characters.
                        foreach ($this->chop($token, $width, $cs) as $i => $piece) {
                            if ($i > 0) $lines[] = $line;
                            $line = $piece;
                        }
                        continue;
                    }
                    $line = $candidate;
                    continue;
                }
                $lines[] = rtrim($line);
                if ($this->widthOfString(rtrim($token), $cs) > $width + 0.001) {
                    $line = '';
                    foreach ($this->chop($token, $width, $cs) as $i => $piece) {
                        if ($i > 0) $lines[] = $line;
                        $line = $piece;
                    }
                } else {
                    $line = $token;
                }
            }
            $lines[] = rtrim($line);
        }
        return $lines;
    }

    /** @return list<string> */
    private function chop(string $word, float $width, float $cs): array
    {
        $pieces = [];
        $cur = '';
        foreach (mb_str_split($word) as $ch) {
            if ($cur !== '' && $this->widthOfString($cur . $ch, $cs) > $width) {
                $pieces[] = $cur;
                $cur = '';
            }
            $cur .= $ch;
        }
        $pieces[] = $cur;
        return $pieces;
    }

    public function heightOfString(string $text, ?float $width): float
    {
        return count($this->wrap($text, $width)) * $this->currentLineHeight();
    }

    /**
     * Draws text like PDFKit's doc.text(text, x, y, options).
     * Options: width, align (left|center|right), lineBreak (default true), ellipsis, height, characterSpacing.
     * Afterwards $this->y is just below the last line.
     */
    public function text(string $text, ?float $x = null, ?float $y = null, array $o = []): self
    {
        $x ??= $this->x;
        $y ??= $this->y;
        $width = $o['width'] ?? null;
        $cs = (float) ($o['characterSpacing'] ?? 0);
        $align = $o['align'] ?? 'left';
        $lh = $this->currentLineHeight();
        $lineBreak = $o['lineBreak'] ?? true;
        $lines = $lineBreak ? $this->wrap($text, $width, $cs) : [str_replace("\n", ' ', $text)];
        $maxLines = PHP_INT_MAX;
        if (isset($o['height'])) $maxLines = max(1, (int) floor(($o['height'] + 0.01) / $lh));
        if (!$lineBreak && !empty($o['ellipsis']) && $width !== null) $maxLines = 1;
        if (count($lines) > $maxLines || (!$lineBreak && !empty($o['ellipsis']) && $width !== null && $this->widthOfString($lines[0], $cs) > $width)) {
            $lines = array_slice($lines, 0, $maxLines);
            if (!empty($o['ellipsis']) && $width !== null) {
                $last = rtrim($lines[$maxLines - 1] ?? $lines[count($lines) - 1]);
                while ($last !== '' && $this->widthOfString($last . '…', $cs) > $width) $last = rtrim(mb_substr($last, 0, -1));
                $lines[count($lines) - 1] = $last . '…';
            }
        }
        $baseline = $this->font->ascender() / 1000 * $this->fontSize;
        // Like PDFKit, wrapped text without a fixed height flows onto a new page at the bottom margin.
        $flow = $lineBreak && !isset($o['height']);
        $ly = $y;
        foreach ($lines as $line) {
            if ($flow && $ly + $lh > $this->pageHeight - $this->margins['bottom'] && $ly > $this->margins['top'] + 0.01) {
                $this->addPage();
                $ly = $this->margins['top'];
            }
            $lx = $x;
            if ($width !== null && $align !== 'left') {
                $w = $this->widthOfString($line, $cs);
                $lx = $align === 'right' ? $x + $width - $w : $x + ($width - $w) / 2;
            }
            if ($line !== '') $this->showText($line, $lx, $ly + $baseline, $cs);
            $ly += $lh;
        }
        $this->x = $x;
        $this->y = $ly;
        return $this;
    }

    private function showText(string $line, float $x, float $baseline, float $cs): void
    {
        $op = 'BT /' . $this->font->key . ' ' . self::n($this->fontSize) . ' Tf ';
        if ($cs != 0.0) $op .= self::n($cs) . ' Tc ';
        $op .= '1 0 0 -1 ' . self::n($x) . ' ' . self::n($baseline) . ' Tm ' . $this->font->encode($line) . ' Tj';
        // Character spacing is part of the graphics state and would carry over to later text.
        $op .= $cs != 0.0 ? ' 0 Tc ET' : ' ET';
        $this->out($op);
    }

    /**
     * Text made of several runs (font, colour) wrapped together — PDFKit's `continued: true`.
     * @param list<array{0:string,1:string,2:string}> $runs [text, font name, colour]
     */
    public function richText(array $runs, float $x, float $y, float $width): self
    {
        $tokens = [];
        foreach ($runs as [$text, $font, $color]) {
            preg_match_all('/\S+\s*|\s+/u', $text, $m);
            foreach ($m[0] as $t) $tokens[] = [$t, $font, $color];
        }
        $lines = [[]];
        $lineWidth = 0.0;
        foreach ($tokens as [$t, $font, $color]) {
            $this->font($font);
            $w = $this->widthOfString($t);
            $wTrim = $this->widthOfString(rtrim($t));
            if ($lines[count($lines) - 1] && $lineWidth + $wTrim > $width) {
                $lines[] = [];
                $lineWidth = 0.0;
            }
            $lines[count($lines) - 1][] = [$t, $font, $color, $w];
            $lineWidth += $w;
        }
        $lh = 0.0;
        foreach ($runs as [, $font]) $lh = max($lh, $this->font($font)->currentLineHeight());
        foreach ($lines as $i => $line) {
            $cx = $x;
            foreach ($line as [$t, $font, $color, $w]) {
                $this->font($font)->fillColor($color);
                $baseline = $this->font->ascender() / 1000 * $this->fontSize;
                if (trim($t) !== '') $this->showText($t, $cx, $y + $i * $lh + $baseline, 0);
                $cx += $w;
            }
        }
        $this->x = $x;
        $this->y = $y + count($lines) * $lh;
        return $this;
    }

    // ------------------------------------------------------------------ graphics

    public function save(): self { $this->out('q'); return $this; }
    public function restore(): self { $this->out('Q'); return $this; }

    public function transform(float $a, float $b, float $c, float $d, float $e, float $f): self
    {
        $this->out(implode(' ', array_map([self::class, 'n'], [$a, $b, $c, $d, $e, $f])) . ' cm');
        return $this;
    }

    public function translate(float $x, float $y): self { return $this->transform(1, 0, 0, 1, $x, $y); }
    public function scale(float $k): self { return $this->transform($k, 0, 0, $k, 0, 0); }

    /** PDFKit's rotate(angle, { origin }). */
    public function rotate(float $angle, ?array $origin = null): self
    {
        $rad = $angle * M_PI / 180;
        $cos = cos($rad);
        $sin = sin($rad);
        $x = $y = 0.0;
        if ($origin !== null) {
            [$ox, $oy] = $origin;
            $x1 = $ox * $cos - $oy * $sin;
            $y1 = $ox * $sin + $oy * $cos;
            $x = $ox - $x1;
            $y = $oy - $y1;
        }
        return $this->transform($cos, $sin, -$sin, $cos, $x, $y);
    }

    public function lineWidth(float $w): self { $this->out(self::n($w) . ' w'); return $this; }
    public function lineJoin(string $j): self { $this->out(['miter' => 0, 'round' => 1, 'bevel' => 2][$j] . ' j'); return $this; }
    public function dash(float $length, float $space): self { $this->out('[' . self::n($length) . ' ' . self::n($space) . '] 0 d'); return $this; }
    public function undash(): self { $this->out('[] 0 d'); return $this; }

    public function moveTo(float $x, float $y): self { $this->out(self::n($x) . ' ' . self::n($y) . ' m'); return $this; }
    public function lineTo(float $x, float $y): self { $this->out(self::n($x) . ' ' . self::n($y) . ' l'); return $this; }
    public function bezierCurveTo(float $a, float $b, float $c, float $d, float $x, float $y): self
    {
        $this->out(implode(' ', array_map([self::class, 'n'], [$a, $b, $c, $d, $x, $y])) . ' c');
        return $this;
    }
    public function closePath(): self { $this->out('h'); return $this; }

    public function rect(float $x, float $y, float $w, float $h): self
    {
        $this->out(self::n($x) . ' ' . self::n($y) . ' ' . self::n($w) . ' ' . self::n($h) . ' re');
        return $this;
    }

    public function roundedRect(float $x, float $y, float $w, float $h, float $r): self
    {
        $r = min($r, 0.5 * $w, 0.5 * $h);
        $c = $r * (1.0 - KAPPA);
        $this->moveTo($x + $r, $y);
        $this->lineTo($x + $w - $r, $y);
        $this->bezierCurveTo($x + $w - $c, $y, $x + $w, $y + $c, $x + $w, $y + $r);
        $this->lineTo($x + $w, $y + $h - $r);
        $this->bezierCurveTo($x + $w, $y + $h - $c, $x + $w - $c, $y + $h, $x + $w - $r, $y + $h);
        $this->lineTo($x + $r, $y + $h);
        $this->bezierCurveTo($x + $c, $y + $h, $x, $y + $h - $c, $x, $y + $h - $r);
        $this->lineTo($x, $y + $r);
        $this->bezierCurveTo($x, $y + $c, $x + $c, $y, $x + $r, $y);
        return $this->closePath();
    }

    public function ellipse(float $cx, float $cy, float $rx, ?float $ry = null): self
    {
        $ry ??= $rx;
        $x = $cx - $rx;
        $y = $cy - $ry;
        $ox = $rx * KAPPA;
        $oy = $ry * KAPPA;
        $xe = $x + $rx * 2;
        $ye = $y + $ry * 2;
        $xm = $x + $rx;
        $ym = $y + $ry;
        $this->moveTo($x, $ym);
        $this->bezierCurveTo($x, $ym - $oy, $xm - $ox, $y, $xm, $y);
        $this->bezierCurveTo($xm + $ox, $y, $xe, $ym - $oy, $xe, $ym);
        $this->bezierCurveTo($xe, $ym + $oy, $xm + $ox, $ye, $xm, $ye);
        $this->bezierCurveTo($xm - $ox, $ye, $x, $ym + $oy, $x, $ym);
        return $this->closePath();
    }

    public function circle(float $cx, float $cy, float $r): self
    {
        return $this->ellipse($cx, $cy, $r, $r);
    }

    public function fill(?string $color = null): self
    {
        if ($color !== null) $this->fillColor($color);
        $this->out('f');
        return $this;
    }

    public function stroke(?string $color = null): self
    {
        if ($color !== null) $this->strokeColor($color);
        $this->out('S');
        return $this;
    }

    public function fillAndStroke(string $fill, string $stroke): self
    {
        $this->fillColor($fill)->strokeColor($stroke);
        $this->out('B');
        return $this;
    }

    public function clip(): self
    {
        $this->out('W n');
        return $this;
    }

    /** SVG path data (M L H V C S Q T Z, absolute and relative). */
    public function path(string $d): self
    {
        preg_match_all('/([MmLlHhVvCcSsQqTtZz])|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/', $d, $m, PREG_SET_ORDER);
        $cmd = '';
        $nums = [];
        $segments = [];
        foreach ($m as $tok) {
            if ($tok[1] !== '') {
                if ($cmd !== '') $segments[] = [$cmd, $nums];
                $cmd = $tok[1];
                $nums = [];
            } else {
                $nums[] = (float) $tok[2];
            }
        }
        if ($cmd !== '') $segments[] = [$cmd, $nums];
        $cx = $cy = $sx = $sy = 0.0;
        $lastCtrl = null;
        foreach ($segments as [$c, $a]) {
            $rel = ctype_lower($c);
            $C = strtoupper($c);
            $arity = ['M' => 2, 'L' => 2, 'H' => 1, 'V' => 1, 'C' => 6, 'S' => 4, 'Q' => 4, 'T' => 2, 'Z' => 0][$C];
            if ($arity === 0) {
                $this->closePath();
                $cx = $sx;
                $cy = $sy;
                $lastCtrl = null;
                continue;
            }
            $groups = array_chunk($a, $arity);
            foreach ($groups as $gi => $g) {
                if (count($g) < $arity) break;
                $ox = $rel ? $cx : 0.0;
                $oy = $rel ? $cy : 0.0;
                switch ($C) {
                    case 'M':
                        if ($gi === 0) {
                            $cx = $g[0] + $ox; $cy = $g[1] + $oy; $sx = $cx; $sy = $cy;
                            $this->moveTo($cx, $cy);
                        } else {
                            $cx = $g[0] + $ox; $cy = $g[1] + $oy;
                            $this->lineTo($cx, $cy);
                        }
                        $lastCtrl = null;
                        break;
                    case 'L':
                        $cx = $g[0] + $ox; $cy = $g[1] + $oy;
                        $this->lineTo($cx, $cy);
                        $lastCtrl = null;
                        break;
                    case 'H':
                        $cx = $g[0] + $ox;
                        $this->lineTo($cx, $cy);
                        $lastCtrl = null;
                        break;
                    case 'V':
                        $cy = $g[0] + $oy;
                        $this->lineTo($cx, $cy);
                        $lastCtrl = null;
                        break;
                    case 'C':
                        $this->bezierCurveTo($g[0] + $ox, $g[1] + $oy, $g[2] + $ox, $g[3] + $oy, $g[4] + $ox, $g[5] + $oy);
                        $lastCtrl = [$g[2] + $ox, $g[3] + $oy];
                        $cx = $g[4] + $ox; $cy = $g[5] + $oy;
                        break;
                    case 'S':
                        $c1 = $lastCtrl ? [2 * $cx - $lastCtrl[0], 2 * $cy - $lastCtrl[1]] : [$cx, $cy];
                        $this->bezierCurveTo($c1[0], $c1[1], $g[0] + $ox, $g[1] + $oy, $g[2] + $ox, $g[3] + $oy);
                        $lastCtrl = [$g[0] + $ox, $g[1] + $oy];
                        $cx = $g[2] + $ox; $cy = $g[3] + $oy;
                        break;
                    case 'Q':
                    case 'T':
                        if ($C === 'Q') {
                            $q = [$g[0] + $ox, $g[1] + $oy];
                            $end = [$g[2] + $ox, $g[3] + $oy];
                        } else {
                            $q = $lastCtrl ? [2 * $cx - $lastCtrl[0], 2 * $cy - $lastCtrl[1]] : [$cx, $cy];
                            $end = [$g[0] + $ox, $g[1] + $oy];
                        }
                        $this->bezierCurveTo($cx + 2 / 3 * ($q[0] - $cx), $cy + 2 / 3 * ($q[1] - $cy),
                            $end[0] + 2 / 3 * ($q[0] - $end[0]), $end[1] + 2 / 3 * ($q[1] - $end[1]), $end[0], $end[1]);
                        $lastCtrl = $q;
                        [$cx, $cy] = $end;
                        break;
                }
            }
        }
        return $this;
    }

    // ------------------------------------------------------------------ images

    /** Draws a PNG (greyscale, RGB or palette, without transparency) scaled to the given height. Throws if unsupported. */
    public function image(string $file, float $x, float $y, float $height): self
    {
        if (!isset($this->images[$file])) $this->images[$file] = self::readPng($file) + ['name' => 'Im' . (count($this->images) + 1), 'id' => 0];
        $img = $this->images[$file];
        $w = $height * $img['width'] / $img['height'];
        $this->save();
        $this->transform($w, 0, 0, -$height, $x, $y + $height);
        $this->out('/' . $img['name'] . ' Do');
        $this->restore();
        return $this;
    }

    private static function readPng(string $file): array
    {
        $data = @file_get_contents($file);
        if ($data === false || substr($data, 0, 8) !== "\x89PNG\r\n\x1a\n") throw new \RuntimeException('Not a PNG file');
        $p = 8;
        $idat = '';
        $palette = '';
        $info = null;
        while ($p + 8 <= strlen($data)) {
            $len = unpack('N', $data, $p)[1];
            $type = substr($data, $p + 4, 4);
            $chunk = substr($data, $p + 8, $len);
            $p += 12 + $len;
            if ($type === 'IHDR') $info = unpack('Nwidth/Nheight/Cbits/Ccolor/Ccompression/Cfilter/Cinterlace', $chunk);
            elseif ($type === 'PLTE') $palette = $chunk;
            elseif ($type === 'IDAT') $idat .= $chunk;
            elseif ($type === 'tRNS') throw new \RuntimeException('Transparent PNGs are not supported');
            elseif ($type === 'IEND') break;
        }
        if (!$info || $info['interlace'] !== 0 || !in_array($info['color'], [0, 2, 3], true) || $info['bits'] > 8) {
            throw new \RuntimeException('Unsupported PNG (use 8-bit greyscale, RGB or palette, non-interlaced, no transparency)');
        }
        $colors = $info['color'] === 2 ? 3 : 1;
        $colorSpace = match ($info['color']) {
            0 => '/DeviceGray',
            2 => '/DeviceRGB',
            3 => '[/Indexed /DeviceRGB ' . (intdiv(strlen($palette), 3) - 1) . ' <' . bin2hex($palette) . '>]',
        };
        return [
            'width' => $info['width'],
            'height' => $info['height'],
            'bits' => $info['bits'],
            'colors' => $colors,
            'colorSpace' => $colorSpace,
            'data' => $idat,
        ];
    }

    // ------------------------------------------------------------------ output

    public function output(): string
    {
        $objects = [];
        $reserve = function () use (&$objects): int {
            $objects[] = null;
            return count($objects);
        };
        $set = function (int $id, string $body) use (&$objects): void {
            $objects[$id - 1] = $body;
        };
        $stream = function (string $dict, string $data, bool $compress = true): string {
            if ($compress) {
                $data = gzcompress($data, 6);
                $dict .= ' /Filter /FlateDecode';
            }
            return '<< ' . $dict . ' /Length ' . strlen($data) . " >>\nstream\n" . $data . "\nendstream";
        };

        $catalogId = $reserve();
        $pagesId = $reserve();
        $infoId = $reserve();

        foreach ($this->images as $file => $img) {
            $id = $reserve();
            $this->images[$file]['id'] = $id;
            $set($id, $stream(sprintf('/Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace %s /BitsPerComponent %d /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors %d /BitsPerComponent %d /Columns %d >>',
                $img['width'], $img['height'], $img['colorSpace'], $img['bits'], $img['colors'], $img['bits'], $img['width']), $img['data'], false));
        }

        $fontRefs = '';
        foreach ($this->fonts as $font) {
            $font->objectId = $reserve();
            $fontRefs .= '/' . $font->key . ' ' . $font->objectId . ' 0 R ';
        }
        $xobjects = '';
        foreach ($this->images as $img) $xobjects .= '/' . $img['name'] . ' ' . $img['id'] . ' 0 R ';
        $resources = '<< /ProcSet [/PDF /Text /ImageB /ImageC /ImageI] /Font << ' . $fontRefs . '>>' . ($xobjects !== '' ? ' /XObject << ' . $xobjects . '>>' : '') . ' >>';

        $kids = [];
        foreach ($this->pages as $content) {
            $contentId = $reserve();
            $set($contentId, $stream('', $content));
            $pageId = $reserve();
            $kids[] = "$pageId 0 R";
            $set($pageId, sprintf('<< /Type /Page /Parent %d 0 R /MediaBox [0 0 %s %s] /Contents %d 0 R /Resources %s >>',
                $pagesId, self::n($this->pageWidth), self::n($this->pageHeight), $contentId, $resources));
        }
        $set($pagesId, '<< /Type /Pages /Kids [' . implode(' ', $kids) . '] /Count ' . count($kids) . ' >>');
        $set($catalogId, "<< /Type /Catalog /Pages $pagesId 0 R >>");

        foreach ($this->fonts as $font) $this->writeFont($font, $reserve, $set, $stream);

        $infoDict = '';
        foreach ($this->info + ['Producer' => 'Artizia Countertop Studio (PHP edition)'] as $k => $v) $infoDict .= "/$k " . self::textString($v) . ' ';
        $infoDict .= '/CreationDate (D:' . gmdate('YmdHis') . "Z)";
        $set($infoId, "<< $infoDict >>");

        $pdf = "%PDF-1.7\n%\xE2\xE3\xCF\xD3\n";
        $offsets = [];
        foreach ($objects as $i => $body) {
            $offsets[$i] = strlen($pdf);
            $pdf .= ($i + 1) . " 0 obj\n" . $body . "\nendobj\n";
        }
        $xref = strlen($pdf);
        $pdf .= "xref\n0 " . (count($objects) + 1) . "\n0000000000 65535 f \n";
        foreach ($offsets as $o) $pdf .= sprintf("%010d 00000 n \n", $o);
        $id = md5($pdf);
        $pdf .= "trailer\n<< /Size " . (count($objects) + 1) . " /Root $catalogId 0 R /Info $infoId 0 R /ID [<$id> <$id>] >>\nstartxref\n$xref\n%%EOF\n";
        return $pdf;
    }

    private function writeFont(PdfFont $font, callable $reserve, callable $set, callable $stream): void
    {
        if ($font->ttf === null) {
            $set($font->objectId, '<< /Type /Font /Subtype /Type1 /BaseFont /' . $font->builtin . ' /Encoding /WinAnsiEncoding >>');
            return;
        }
        $ttf = $font->ttf;
        $used = $font->used;
        ksort($used);
        $tag = '';
        $hash = crc32($font->key . implode(',', array_keys($used)));
        for ($i = 0; $i < 6; $i++) { $tag .= chr(65 + $hash % 26); $hash = intdiv($hash, 26); }
        $baseName = $tag . '+' . $ttf->psName;
        $program = $ttf->subset(array_keys($used));
        $scale = 1000 / $ttf->unitsPerEm;

        $fileId = $reserve();
        $set($fileId, $stream('/Length1 ' . strlen($program), $program));
        $descId = $reserve();
        $set($descId, sprintf('<< /Type /FontDescriptor /FontName /%s /Flags 32 /FontBBox [%s] /ItalicAngle %s /Ascent %s /Descent %s /CapHeight %s /StemV 80 /FontFile2 %d 0 R >>',
            $baseName, implode(' ', array_map(fn ($v) => self::n($v * $scale), $ttf->bbox)), self::n($ttf->italicAngle),
            self::n($ttf->ascender * $scale), self::n($ttf->descender * $scale), self::n($ttf->capHeight * $scale), $fileId));
        $widths = '';
        foreach (array_keys($used) as $gid) $widths .= $gid . ' [' . self::n($ttf->advance1000($gid)) . '] ';
        $cidId = $reserve();
        $set($cidId, sprintf('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /%s /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor %d 0 R /W [%s] /CIDToGIDMap /Identity >>',
            $baseName, $descId, trim($widths)));
        $cmap = "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n";
        foreach (array_chunk($used, 100, true) as $chunk) {
            $cmap .= count($chunk) . " beginbfchar\n";
            foreach ($chunk as $gid => $cp) $cmap .= sprintf('<%04X> <%s>', $gid, strtoupper(bin2hex(mb_convert_encoding(mb_chr($cp), 'UTF-16BE', 'UTF-8')))) . "\n";
            $cmap .= "endbfchar\n";
        }
        $cmap .= "endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend";
        $toUnicodeId = $reserve();
        $set($toUnicodeId, $stream('', $cmap));
        $set($font->objectId, sprintf('<< /Type /Font /Subtype /Type0 /BaseFont /%s /Encoding /Identity-H /DescendantFonts [%d 0 R] /ToUnicode %d 0 R >>',
            $baseName, $cidId, $toUnicodeId));
    }

    /** A PDF text string: plain ASCII in parentheses, anything else as UTF-16BE hex. */
    private static function textString(string $s): string
    {
        if (preg_match('/^[\x20-\x7E]*$/', $s)) return '(' . strtr($s, ['\\' => '\\\\', '(' => '\\(', ')' => '\\)']) . ')';
        return '<FEFF' . strtoupper(bin2hex(mb_convert_encoding($s, 'UTF-16BE', 'UTF-8'))) . '>';
    }
}
