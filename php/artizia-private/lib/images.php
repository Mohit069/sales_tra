<?php
/**
 * Photo storage with GD. The slab pattern is never altered — images are only
 * resized (the square swatch is a centre crop of the same photo).
 *   original  JPEG ≤ 3000 px   full-screen zoom
 *   large     WebP ≤ 1800 px   product detail view      (JPEG if this PHP has no WebP)
 *   thumb     WebP ≤ 720 px    catalogue cards
 *   swatch    JPEG 280×280     invoice table thumbnail (PDF + preview)
 *   print     JPEG ≤ 1200 px   showcase page of the PDF
 */

const COLOUR_FAMILIES = ['White', 'Grey', 'Black', 'Beige & Cream', 'Brown', 'Green & Teal', 'Blue'];

function gd_required(): void
{
    if (!function_exists('imagecreatefromstring')) {
        throw new HttpError(500, 'The PHP GD extension is not enabled on this hosting. Enable "gd" in hPanel → Advanced → PHP Configuration → Extensions.');
    }
}

/** Decode, apply the camera's EXIF rotation and flatten transparency onto white. */
function gd_load(string $binary): GdImage
{
    gd_required();
    $img = @imagecreatefromstring($binary);
    if (!$img) throw bad_request('This image could not be read — please use a JPG, PNG or WebP file');
    if (function_exists('exif_read_data') && substr($binary, 0, 2) === "\xFF\xD8") {
        $exif = @exif_read_data('data://image/jpeg;base64,' . base64_encode($binary));
        $o = (int)($exif['Orientation'] ?? 1);
        if (in_array($o, [2, 4, 5, 7], true)) imageflip($img, IMG_FLIP_HORIZONTAL);
        if (in_array($o, [3, 4], true)) $img = imagerotate($img, 180, 0);
        if (in_array($o, [5, 6], true)) $img = imagerotate($img, -90, 0);
        if (in_array($o, [7, 8], true)) $img = imagerotate($img, 90, 0);
    }
    $w = imagesx($img);
    $h = imagesy($img);
    $flat = imagecreatetruecolor($w, $h);
    imagefill($flat, 0, 0, imagecolorallocate($flat, 255, 255, 255));
    imagecopy($flat, $img, 0, 0, 0, 0, $w, $h);
    return $flat;
}

/** Fit inside $max×$max without enlarging. */
function gd_fit(GdImage $src, int $max): GdImage
{
    $w = imagesx($src);
    $h = imagesy($src);
    $scale = min(1, $max / max($w, $h));
    if ($scale >= 1) return $src;
    $nw = max(1, (int)round($w * $scale));
    $nh = max(1, (int)round($h * $scale));
    $dst = imagecreatetruecolor($nw, $nh);
    imagecopyresampled($dst, $src, 0, 0, 0, 0, $nw, $nh, $w, $h);
    return $dst;
}

/** Centre crop to fill $size×$size. */
function gd_cover(GdImage $src, int $size): GdImage
{
    $w = imagesx($src);
    $h = imagesy($src);
    $side = min($w, $h);
    $dst = imagecreatetruecolor($size, $size);
    imagecopyresampled($dst, $src, 0, 0, (int)(($w - $side) / 2), (int)(($h - $side) / 2), $size, $size, $side, $side);
    return $dst;
}

function gd_save(GdImage $img, string $path, string $format, int $quality): void
{
    $ok = $format === 'webp' ? imagewebp($img, $path, $quality) : ($format === 'png' ? imagepng($img, $path, 6) : imagejpeg($img, $path, $quality));
    if (!$ok) throw new HttpError(500, 'Could not save the image — check that the uploads folder is writable');
}

function process_image(string $binary, string $dirRel, string $baseName): array
{
    $dirAbs = uploads_dir() . '/' . $dirRel;
    if (!is_dir($dirAbs) && !@mkdir($dirAbs, 0755, true)) throw new HttpError(500, 'Cannot create the uploads folder');
    $rel = fn ($suffix) => str_replace('\\', '/', "$dirRel/$baseName-$suffix");
    $webp = function_exists('imagewebp');

    $src = gd_load($binary);
    $orig = gd_fit($src, 3000);
    gd_save($orig, uploads_dir() . '/' . $rel('original.jpg'), 'jpg', 90);

    $large = $rel($webp ? 'large.webp' : 'large.jpg');
    $thumb = $rel($webp ? 'thumb.webp' : 'thumb.jpg');
    gd_save(gd_fit($orig, 1800), uploads_dir() . '/' . $large, $webp ? 'webp' : 'jpg', 84);
    gd_save(gd_fit($orig, 720), uploads_dir() . '/' . $thumb, $webp ? 'webp' : 'jpg', 80);
    gd_save(gd_cover($orig, 280), uploads_dir() . '/' . $rel('swatch.jpg'), 'jpg', 86);
    gd_save(gd_fit($orig, 1200), uploads_dir() . '/' . $rel('print.jpg'), 'jpg', 84);

    return [
        'original' => $rel('original.jpg'), 'large' => $large, 'thumb' => $thumb, 'swatch' => $rel('swatch.jpg'), 'print' => $rel('print.jpg'),
        'width' => imagesx($orig), 'height' => imagesy($orig),
    ];
}

/** Logo / signature (PNG keeps transparency). */
function process_brand_image(string $binary, string $name): string
{
    gd_required();
    $src = @imagecreatefromstring($binary);
    if (!$src) throw bad_request('This image could not be read — please use a PNG, JPG or WebP file');
    $w = imagesx($src);
    $h = imagesy($src);
    $scale = min(1, 1200 / $w, 600 / $h);
    $nw = max(1, (int)round($w * $scale));
    $nh = max(1, (int)round($h * $scale));
    $dst = imagecreatetruecolor($nw, $nh);
    imagealphablending($dst, false);
    imagesavealpha($dst, true);
    imagefill($dst, 0, 0, imagecolorallocatealpha($dst, 0, 0, 0, 127));
    imagecopyresampled($dst, $src, 0, 0, 0, 0, $nw, $nh, $w, $h);
    $dir = uploads_dir() . '/brand';
    if (!is_dir($dir)) @mkdir($dir, 0755, true);
    $file = 'brand/' . $name . '-' . (int)(microtime(true) * 1000) . '.png';
    gd_save($dst, uploads_dir() . '/' . $file, 'png', 0);
    return $file;
}

function average_colour(string $binary): array
{
    $src = gd_load($binary);
    $small = imagecreatetruecolor(48, 48);
    $w = imagesx($src);
    $h = imagesy($src);
    $side = min($w, $h);
    imagecopyresampled($small, $src, 0, 0, (int)(($w - $side) / 2), (int)(($h - $side) / 2), 48, 48, $side, $side);
    $r = $g = $b = 0;
    for ($y = 0; $y < 48; $y++) {
        for ($x = 0; $x < 48; $x++) {
            $c = imagecolorat($small, $x, $y);
            $r += ($c >> 16) & 0xff;
            $g += ($c >> 8) & 0xff;
            $b += $c & 0xff;
        }
    }
    $n = 48 * 48;
    return ['r' => $r / $n, 'g' => $g / $n, 'b' => $b / $n];
}

/** An explicit colour word in the product name wins over the photo average. */
function family_from_name(?string $name): ?string
{
    $n = strtolower((string)$name);
    if (preg_match('/\b(black|nero)\b/', $n)) return 'Black';
    if (preg_match('/\b(white|bianco)\b/', $n)) return 'White';
    if (preg_match('/\b(gr[ae]y|grigio)\b/', $n)) return 'Grey';
    if (preg_match('/\b(beige|cream|ivory)\b/', $n)) return 'Beige & Cream';
    if (preg_match('/\b(brown|walnut|mocha)\b/', $n)) return 'Brown';
    return null;
}

function classify_colour(float $r, float $g, float $b, ?string $name = null): string
{
    $byName = family_from_name($name);
    if ($byName) return $byName;
    $rn = $r / 255; $gn = $g / 255; $bn = $b / 255;
    $max = max($rn, $gn, $bn); $min = min($rn, $gn, $bn);
    $l = ($max + $min) / 2;
    $h = 0; $s = 0;
    if ($max != $min) {
        $d = $max - $min;
        $s = $l > 0.5 ? $d / (2 - $max - $min) : $d / ($max + $min);
        if ($max == $rn) $h = (($gn - $bn) / $d + ($gn < $bn ? 6 : 0)) * 60;
        elseif ($max == $gn) $h = (($bn - $rn) / $d + 2) * 60;
        else $h = (($rn - $gn) / $d + 4) * 60;
    }
    $chroma = (max($r, $g, $b) - min($r, $g, $b)) / 255;
    $warm = ($h >= 0 && $h < 70) && $chroma > 0.04;
    if ($l < 0.18) return 'Black';
    if ($chroma > 0.08 && $h >= 150 && $h < 260) return $h < 200 ? 'Green & Teal' : 'Blue';
    if ($chroma > 0.10 && $h >= 70 && $h < 150) return 'Green & Teal';
    if ($warm && $l < 0.55) return 'Brown';
    if ($l < 0.26) return 'Black';
    if ($warm && $chroma > 0.045 && ($chroma > 0.08 || $l < 0.8)) return 'Beige & Cream';
    if ($l > 0.84 && $chroma < 0.06) return 'White';
    if ($warm && $chroma > 0.045) return 'Beige & Cream';
    if ($l > 0.78 && $s < 0.2) return 'White';
    return 'Grey';
}

/** Read an uploaded file from $_FILES (single entry). */
function uploaded_file(array $f): array
{
    if (($f['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_INI_SIZE || ($f['error'] ?? 0) === UPLOAD_ERR_FORM_SIZE) {
        throw new HttpError(413, 'Image is too large for this hosting’s upload limit');
    }
    if (($f['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'] ?? '')) throw bad_request('The upload did not arrive — please try again');
    if (($f['size'] ?? 0) > 20 * 1024 * 1024) throw new HttpError(413, 'Image is too large (max 20 MB)');
    $data = file_get_contents($f['tmp_name']);
    $info = @getimagesizefromstring($data);
    return ['name' => (string)($f['name'] ?? 'image'), 'data' => $data, 'mime' => $info['mime'] ?? ''];
}

/** $_FILES[$field] as a list (handles "files[]" and a single "files"). */
function uploaded_files(string $field): array
{
    $f = $_FILES[$field] ?? null;
    if (!$f) return [];
    if (!is_array($f['name'])) return [uploaded_file($f)];
    $out = [];
    foreach ($f['name'] as $i => $_) {
        $out[] = uploaded_file(['name' => $f['name'][$i], 'type' => $f['type'][$i], 'tmp_name' => $f['tmp_name'][$i], 'error' => $f['error'][$i], 'size' => $f['size'][$i]]);
    }
    return $out;
}
