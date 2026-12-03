import { useId, useLayoutEffect, useRef, useState } from 'react';
import { cutoutGeometry } from '../../shared/geometry';
import type { Cutout, Piece, Unit } from '../../shared/types';
import { formatEntered, isMeasurementEmpty, mmOrNull } from '../../shared/units';

const W = 600;      // viewBox width
const RX = 56;      // left of the countertop
const RW = 440;     // countertop width in viewBox units

/** Tracks the rendered width so text stays readable on small screens. */
function useRenderedWidth() {
  const ref = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(W);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width || W));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

function labelSize(text: string, k: number) {
  const fs = 13 * k;
  return { fs, w: text.length * fs * 0.6 + 10 * k, h: fs + 8 * k };
}

/** Dimension label; `yb` is the bottom edge of the label box. */
function Label({ x, yb, text, k, anchor = 'start' }: { x: number; yb: number; text: string; k: number; anchor?: 'start' | 'middle' }) {
  const { fs, w, h } = labelSize(text, k);
  const left = anchor === 'middle' ? x - w / 2 : x;
  return (
    <g>
      <rect x={left} y={yb - h} width={w} height={h} rx={4 * k} fill="#fff" stroke="var(--accent)" strokeWidth={1} opacity={0.96} />
      <text x={left + 5 * k} y={yb - 4 * k - fs * 0.18} className="dim-label" style={{ fontSize: fs }}>{text}</text>
    </g>
  );
}

/**
 * Live top-view diagram of a countertop with the cutout, its reference point
 * and the X (from the left edge) / Y (from the front edge) offsets.
 */
export function CutoutDiagram({ cutout, piece, unit, index }: { cutout: Cutout; piece?: Piece; unit: Unit | ''; index: number }) {
  const uid = useId().replace(/:/g, '');
  const { ref, width } = useRenderedWidth();
  const k = Math.min(2.1, Math.max(1, (W / Math.max(width, 1)) * 0.82));
  const small = 10.5 * k;
  const text = 12 * k;

  const rect = piece?.shape === 'rectangular';
  const pl = rect ? mmOrNull(piece!.length, unit) : null;
  const pw = rect ? mmOrNull(piece!.width, unit) : null;
  const L = pl && pl > 0 ? pl : 3000;
  const D = pw && pw > 0 ? pw : 600;
  const RY = 18 + 14 * k;
  const RH = Math.max(150 + 70 * (k - 1), Math.min(260, RW * (D / L)));
  const bottom = RY + RH;
  const frontY = bottom + 8 + small;
  const lenY = frontY + 10 + text * 0.9;
  const H = lenY + 10 + text * 0.5;
  const sx = RW / L;
  const sy = RH / D;

  const g = cutoutGeometry(cutout, unit);
  const circle = cutout.shape === 'circular';
  const custom = cutout.shape === 'custom';
  const tap = cutout.type === 'tap';
  const defaultLen = circle ? (tap ? 35 : Math.min(D * 0.35, L * 0.12)) : tap ? 40 : Math.min(L * 0.26, D * 2);
  const defaultWid = circle ? defaultLen : tap ? 40 : D * 0.6;
  const cl = g.lengthMm && g.lengthMm > 0 ? g.lengthMm : defaultLen;
  const cw = g.widthMm && g.widthMm > 0 ? g.widthMm : defaultWid;

  const centred = cutout.reference !== 'front-left';
  const drawing = cutout.reference === 'drawing';
  const defX = centred ? L * 0.45 : L * 0.45 - cl / 2;
  const defY = centred ? D * 0.5 : D * 0.5 - cw / 2;
  const X = g.xMm !== null && !drawing ? g.xMm : defX;
  const Y = g.yMm !== null && !drawing ? g.yMm : defY;

  // Cutout box (clamped so it always stays visible inside the drawing).
  let wPx = Math.max(cl * sx, 18);
  let hPx = Math.max(cw * sy, 18);
  if (circle) { const d = Math.max(Math.sqrt(sx * sy) * cl, 26); wPx = d; hPx = d; }
  wPx = Math.min(wPx, RW - 8);
  hPx = Math.min(hPx, RH - 8);
  const px = Math.max(RX, Math.min(RX + RW, RX + X * sx));
  const py = Math.max(RY, Math.min(bottom, bottom - Y * sy));
  let left = centred ? px - wPx / 2 : px;
  let top = centred ? py - hPx / 2 : py - hPx;
  left = Math.max(RX + 2, Math.min(RX + RW - wPx - 2, left));
  top = Math.max(RY + 2, Math.min(bottom - hPx - 2, top));
  const refX = centred ? left + wPx / 2 : left;
  const refY = centred ? top + hPx / 2 : top + hPx;

  const xVal = !isMeasurementEmpty(cutout.x) && unit ? formatEntered(cutout.x, unit) : '';
  const yVal = !isMeasurementEmpty(cutout.y) && unit ? formatEntered(cutout.y, unit) : '';
  const xText = xVal ? `X = ${xVal}` : 'X';
  const yText = yVal ? `Y = ${yVal}` : 'Y';
  const lenLabel = pl ? `Length ${formatEntered(piece!.length, unit)}` : 'Countertop length';
  const depLabel = pw ? `Depth ${formatEntered(piece!.width, unit)}` : 'Depth';
  const refName = cutout.reference === 'front-left' ? 'front-left corner' : 'centre';
  // Labels never cover the reference point: X sits above its line (or below it when it would
  // reach the dot or the top edge); Y sits beside its line near the front edge (or beside the dot).
  const xs = labelSize(xText, k);
  const ys = labelSize(yText, k);
  const xFitsLeft = RX + 6 + xs.w < refX - 10;
  const xAbove = refY - RY > xs.h + 12 && xFitsLeft;
  const xLabelYb = xAbove ? refY - 9 : Math.min(bottom - 4, refY + 9 + xs.h);
  const yNearFront = bottom - refY < ys.h + 18;
  const yLabelYb = yNearFront ? refY - 9 : bottom - 7;
  const yLabelX = Math.min(refX + 10, RX + RW - ys.w - 4);

  const desc = drawing
    ? 'Cutout position will be taken from your uploaded drawing.'
    : `X is measured from the left edge of the countertop to the ${refName} of the cutout${xVal ? ` (${xVal})` : ''}. Y is measured from the front edge to the ${refName}${yVal ? ` (${yVal})` : ''}.`;

  return (
    <figure className="diagram" style={{ marginLeft: 0, marginRight: 0, marginBottom: 0 }} ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={`${uid}-t ${uid}-d`}>
        <title id={`${uid}-t`}>{`Top view of cutout ${index + 1}`}</title>
        <desc id={`${uid}-d`}>{desc}</desc>
        <defs>
          <marker id={`${uid}-a`} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 1 9 5 0 9z" fill="var(--accent)" />
          </marker>
          <marker id={`${uid}-g`} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 1 9 5 0 9z" fill="#8f8f8f" />
          </marker>
          <pattern id={`${uid}-h`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="7" stroke="#d6d6d6" strokeWidth="2" />
          </pattern>
        </defs>

        {/* Countertop */}
        <text x={RX + RW / 2} y={RY - 8} textAnchor="middle" className="dim-small" style={{ fontSize: small }}>Back (wall side)</text>
        <rect x={RX} y={RY} width={RW} height={RH} fill="var(--slab)" stroke="var(--ink)" strokeWidth="1.6" />
        <text x={RX - 12} y={RY + RH / 2} textAnchor="middle" className="dim-small" style={{ fontSize: small }} transform={`rotate(-90 ${RX - 12} ${RY + RH / 2})`}>Left edge</text>
        <line x1={RX} y1={bottom} x2={RX + RW} y2={bottom} stroke="var(--ink)" strokeWidth="3.5" />
        <text x={RX + RW / 2} y={frontY} textAnchor="middle" className="dim-small" style={{ fontSize: small }}>Front edge — where you stand</text>

        {/* Overall length & depth */}
        <line x1={RX} y1={lenY - text * 0.35} x2={RX + RW} y2={lenY - text * 0.35} stroke="#8f8f8f" strokeWidth="1" markerStart={`url(#${uid}-g)`} markerEnd={`url(#${uid}-g)`} />
        <rect x={RX + RW / 2 - lenLabel.length * text * 0.32} y={lenY - text * 1.05} width={lenLabel.length * text * 0.64} height={text * 1.3} fill="#fff" />
        <text x={RX + RW / 2} y={lenY} textAnchor="middle" className="dim-text" style={{ fontSize: text }}>{lenLabel}</text>
        <line x1={RX + RW + 22} y1={RY} x2={RX + RW + 22} y2={bottom} stroke="#8f8f8f" strokeWidth="1" markerStart={`url(#${uid}-g)`} markerEnd={`url(#${uid}-g)`} />
        <text x={RX + RW + 26 + text} y={RY + RH / 2} textAnchor="middle" className="dim-text" style={{ fontSize: text }} transform={`rotate(-90 ${RX + RW + 26 + text} ${RY + RH / 2})`}>{depLabel}</text>

        {/* Cutout */}
        {circle || cutout.shape === 'oval' ? (
          <ellipse cx={left + wPx / 2} cy={top + hPx / 2} rx={wPx / 2} ry={hPx / 2} fill={`url(#${uid}-h)`} stroke="var(--accent)" strokeWidth="2" />
        ) : (
          <rect x={left} y={top} width={wPx} height={hPx} rx={custom ? 0 : 6} fill={`url(#${uid}-h)`} stroke="var(--accent)" strokeWidth="2" strokeDasharray={custom ? '6 4' : undefined} />
        )}
        {custom && <text x={left + wPx / 2} y={top + hPx / 2 + 4} textAnchor="middle" className="dim-small" style={{ fontSize: small }}>Custom</text>}

        {drawing ? (
          <Label x={RX + RW / 2} yb={RY + 14 + 21 * k} text="Position as shown in your drawing" k={k} anchor="middle" />
        ) : (
          <g>
            {/* X: from the left edge, horizontal, to the reference point */}
            <line x1={RX} y1={refY} x2={refX} y2={refY} stroke="var(--accent)" strokeWidth="1.8" strokeDasharray="6 4" markerStart={`url(#${uid}-a)`} markerEnd={`url(#${uid}-a)`} />
            {/* Y: from the front edge, perpendicular, to the reference point */}
            <line x1={refX} y1={bottom} x2={refX} y2={refY} stroke="var(--accent)" strokeWidth="1.8" strokeDasharray="6 4" markerStart={`url(#${uid}-a)`} markerEnd={`url(#${uid}-a)`} />
            <circle cx={refX} cy={refY} r={5.5} fill="#fff" stroke="var(--ink)" strokeWidth="1.8" />
            <circle cx={refX} cy={refY} r={2.2} fill="var(--ink)" />
            <Label x={RX + 6} yb={xLabelYb} text={xText} k={k} />
            <Label x={yLabelX} yb={yLabelYb} text={yText} k={k} />
          </g>
        )}
      </svg>
      <figcaption className="diagram__caption">
        {drawing ? (
          'Upload a drawing below that shows exactly where this cutout sits.'
        ) : (
          <>
            <strong>X</strong> = distance from the <strong>left edge</strong> to the {refName} of the cutout.{' '}
            <strong>Y</strong> = distance from the <strong>front edge</strong> to the {refName}. The dot marks the reference point. Not to scale.
            {(!pl || !pw) && ' Add the countertop length and depth in Step 4 to draw it in proportion.'}
          </>
        )}
      </figcaption>
    </figure>
  );
}
