import { Link, Path, Rect, Svg } from '@react-pdf/renderer';
import { qrShape } from '../qr';

/** A vector QR code for react-pdf; tapping it in a PDF viewer opens the link too. */
export function QrPdf({ value, size, ecc = 'M', border = 2 }: { value: string; size: number; ecc?: 'L' | 'M' | 'Q' | 'H'; border?: number }) {
  const q = qrShape(value, { ecc, border });
  return (
    <Link src={value} style={{ width: size, height: size, textDecoration: 'none' }}>
      <Svg width={size} height={size} viewBox={`0 0 ${q.size} ${q.size}`}>
        <Rect x={0} y={0} width={q.size} height={q.size} fill="#FFFFFF" />
        <Path d={q.d} fill="#111111" />
      </Svg>
    </Link>
  );
}
