import { qrShape } from '@shared/qr';

/** Vector QR code (scales without blur; prints sharp). */
export function QrCode({ value, className, ecc = 'M', border = 2, label }: { value: string; className?: string; ecc?: 'L' | 'M' | 'Q' | 'H'; border?: number; label?: string }) {
  const q = qrShape(value, { ecc, border });
  return (
    <svg viewBox={`0 0 ${q.size} ${q.size}`} className={className} role="img" aria-label={label ?? 'QR code'} shapeRendering="crispEdges">
      <rect width={q.size} height={q.size} fill="#fff" />
      <path d={q.d} fill="#111" />
    </svg>
  );
}

/** Saves the QR code as a PNG (for WhatsApp, Instagram or printing stickers). */
export async function downloadQrPng(value: string, fileName: string, px = 1024) {
  const q = qrShape(value, { ecc: 'M', border: 4 });
  const cell = Math.max(1, Math.floor(px / q.size));
  const canvas = Object.assign(document.createElement('canvas'), { width: cell * q.size, height: cell * q.size });
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#111';
  ctx.scale(cell, cell);
  ctx.fill(new Path2D(q.d));
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: fileName });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
