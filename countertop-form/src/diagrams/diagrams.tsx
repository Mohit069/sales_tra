import type { EdgeProfile, PieceShape } from '../../shared/types';

/** Cross-section of a countertop edge, traced from the supplied Artizia reference sheet. */
export function EdgeProfileArt({ profile, title }: { profile: Pick<EdgeProfile, 'path' | 'image' | 'name'>; title?: boolean }) {
  if (profile.image && !profile.path) {
    return <img src={profile.image} alt={title ? profile.name : ''} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />;
  }
  return (
    <svg viewBox="-3 -3 108 62" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title ? `${profile.name} edge profile` : undefined}>
      <path d={profile.path} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Small outline icons for the piece-shape choice. */
export function ShapeIcon({ shape }: { shape: PieceShape }) {
  const common = { fill: 'var(--slab)', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' as const };
  return (
    <svg width="46" height="30" viewBox="0 0 46 30" aria-hidden="true">
      {shape === 'rectangular' && <rect x="2" y="8" width="42" height="14" rx="1" {...common} />}
      {shape === 'l-shape' && <path d="M2 2h12v14h30v12H2z" {...common} />}
      {shape === 'u-shape' && <path d="M2 2h11v15h20V2h11v26H2z" {...common} />}
      {shape === 'irregular' && <path d="M3 6 20 3l22 6-3 17-24 2-12-8z" {...common} strokeDasharray="3 2" />}
    </svg>
  );
}

/** Top view explaining Length vs Width / Depth for a straight countertop. */
export function PieceDimensionDiagram() {
  return (
    <svg viewBox="0 0 420 210" role="img" aria-labelledby="piece-diagram-title piece-diagram-desc">
      <title id="piece-diagram-title">How to measure a countertop</title>
      <desc id="piece-diagram-desc">Top view. Length runs left to right along the front edge. Width or depth runs from the front edge back to the wall.</desc>
      <defs>
        <pattern id="wall-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="8" stroke="var(--line-strong)" strokeWidth="2" />
        </pattern>
        <marker id="arw" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 1 9 5 0 9z" fill="var(--accent)" />
        </marker>
      </defs>
      <rect x="40" y="22" width="300" height="14" fill="url(#wall-hatch)" />
      <text x="190" y="16" textAnchor="middle" className="dim-small">Wall (back)</text>
      <rect x="40" y="36" width="300" height="96" fill="var(--slab)" stroke="var(--ink)" strokeWidth="1.6" />
      <text x="190" y="90" textAnchor="middle" className="dim-small">Top view of countertop</text>
      <text x="190" y="150" textAnchor="middle" className="dim-small">Front edge — where you stand</text>
      <line x1="40" y1="172" x2="340" y2="172" stroke="var(--accent)" strokeWidth="1.6" markerStart="url(#arw)" markerEnd="url(#arw)" />
      <line x1="40" y1="138" x2="40" y2="180" stroke="var(--line-strong)" />
      <line x1="340" y1="138" x2="340" y2="180" stroke="var(--line-strong)" />
      <rect x="148" y="162" width="84" height="20" fill="#fff" />
      <text x="190" y="177" textAnchor="middle" className="dim-label">LENGTH</text>
      <line x1="372" y1="36" x2="372" y2="132" stroke="var(--accent)" strokeWidth="1.6" markerStart="url(#arw)" markerEnd="url(#arw)" />
      <line x1="344" y1="36" x2="380" y2="36" stroke="var(--line-strong)" />
      <line x1="344" y1="132" x2="380" y2="132" stroke="var(--line-strong)" />
      <text x="392" y="84" textAnchor="middle" className="dim-label" transform="rotate(-90 392 84)">WIDTH / DEPTH</text>
    </svg>
  );
}

export function ThicknessArt({ mm }: { mm: number | null }) {
  const h = mm ? Math.max(6, Math.min(26, mm * 0.75)) : 14;
  const y = 20 - h / 2;
  return (
    <svg className="thickness-art" viewBox="0 0 74 40" aria-hidden="true">
      <path d={`M4 ${y}H56C58 ${y} 60 ${y + 2} 60 ${y + 4}V${y + h}H4`} fill="var(--slab)" stroke="var(--ink)" strokeWidth="1.4" />
      <line x1="67" y1={y} x2="67" y2={y + h} stroke="var(--accent)" strokeWidth="1.4" />
      <line x1="64" y1={y} x2="70" y2={y} stroke="var(--accent)" strokeWidth="1.4" />
      <line x1="64" y1={y + h} x2="70" y2={y + h} stroke="var(--accent)" strokeWidth="1.4" />
    </svg>
  );
}
