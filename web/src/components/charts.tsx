import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { formatMoney, formatMoneyShort } from '@shared/format';
import { cn } from './ui';

/** Validated with the dataviz palette checker (light surface #fff): all checks pass; orange is under 3:1, so the chart keeps its legend and hover values. */
export const SERIES = { quoted: '#257de0', invoiced: '#f47230' };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (ym: string, withYear = false) => {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS[m - 1]}${withYear ? ` ${String(y).slice(2)}` : ''}`;
};

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-4 text-[12.5px] text-ink-2">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5"><span className="size-2.5 rounded-md" style={{ background: i.color }} />{i.label}</span>
      ))}
    </div>
  );
}

/** Grouped columns: quoted vs invoiced per month. Hover a month for exact values. */
export function MonthlyColumns({ data, height = 220, currency = 'INR' }: { data: { month: string; quoted: number; invoiced: number }[]; height?: number; currency?: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const padL = 56, padB = 26, padT = 10;
  const max = niceMax(Math.max(1, ...data.flatMap((d) => [d.quoted, d.invoiced])));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const innerW = Math.max(100, width - padL - 8);
  const innerH = height - padB - padT;
  const band = innerW / Math.max(1, data.length);
  const bar = Math.min(22, Math.max(6, (band - 18) / 2));
  const y = (v: number) => padT + innerH - (v / max) * innerH;
  const col = (x: number, v: number, color: string) => {
    const h = Math.max(0, (v / max) * innerH);
    if (h < 0.5) return null;
    const r = Math.min(5, h, bar / 2);
    const top = padT + innerH - h;
    const bottom = padT + innerH;
    return <path d={`M${x},${bottom} V${top + r} Q${x},${top} ${x + r},${top} H${x + bar - r} Q${x + bar},${top} ${x + bar},${top + r} V${bottom} Z`} fill={color} />;
  };

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <Legend items={[{ label: 'Quoted (Proforma)', color: SERIES.quoted }, { label: 'Invoiced', color: SERIES.invoiced }]} />
        <button className="text-[12px] text-muted underline-offset-2 hover:text-ink hover:underline" onClick={() => setTable((t) => !t)}>{table ? 'Show chart' : 'Show table'}</button>
      </div>
      {table ? (
        <table className="w-full text-[13px]">
          <thead><tr className="text-left text-[11px] uppercase tracking-[0.1em] text-muted"><th className="py-1.5 font-medium">Month</th><th className="py-1.5 text-right font-medium">Quoted</th><th className="py-1.5 text-right font-medium">Invoiced</th></tr></thead>
          <tbody className="divide-y divide-line">{data.map((d) => <tr key={d.month}><td className="py-1.5">{monthLabel(d.month, true)}</td><td className="num py-1.5 text-right">{formatMoney(d.quoted, currency, { decimals: 0 })}</td><td className="num py-1.5 text-right">{formatMoney(d.invoiced, currency, { decimals: 0 })}</td></tr>)}</tbody>
        </table>
      ) : (
        <div ref={ref} className="relative">
          <svg width={width} height={height} role="img" aria-label="Monthly quoted and invoiced value">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={padL} x2={width - 4} y1={y(t)} y2={y(t)} stroke="#eeeeee" strokeWidth={1} />
                <text x={padL - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="#666666">{formatMoneyShort(t, currency).replace('.00', '')}</text>
              </g>
            ))}
            {data.map((d, i) => {
              const cx = padL + band * i + band / 2;
              return (
                <g key={d.month}>
                  {hover === i ? <rect x={padL + band * i + 2} y={padT} width={band - 4} height={innerH} fill="#f5f5f5" rx={5} /> : null}
                  {col(cx - bar - 1, d.quoted, SERIES.quoted)}
                  {col(cx + 1, d.invoiced, SERIES.invoiced)}
                  <text x={cx} y={height - 8} textAnchor="middle" fontSize={11.5} fill={hover === i ? '#111111' : '#666666'}>{monthLabel(d.month)}</text>
                  <rect x={padL + band * i} y={0} width={band} height={height} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onTouchStart={() => setHover(i)} />
                </g>
              );
            })}
            <line x1={padL} x2={width - 4} y1={padT + innerH} y2={padT + innerH} stroke="#d4d4d4" strokeWidth={1} />
          </svg>
          {hover !== null && data[hover] ? (
            <div className="pointer-events-none absolute top-1 z-10 min-w-[170px] rounded-md border border-line bg-white px-3 py-2 shadow-lift"
              style={{ left: Math.min(Math.max(0, padL + band * hover + band / 2 - 85), width - 175) }}>
              <div className="mb-1 text-[12px] font-medium text-ink">{monthLabel(data[hover].month, true)}</div>
              <div className="flex items-center justify-between gap-4 text-[12.5px] text-ink-2"><span className="flex items-center gap-1.5"><span className="size-2 rounded-md" style={{ background: SERIES.quoted }} />Quoted</span><span className="num">{formatMoney(data[hover].quoted, currency, { decimals: 0 })}</span></div>
              <div className="flex items-center justify-between gap-4 text-[12.5px] text-ink-2"><span className="flex items-center gap-1.5"><span className="size-2 rounded-md" style={{ background: SERIES.invoiced }} />Invoiced</span><span className="num">{formatMoney(data[hover].invoiced, currency, { decimals: 0 })}</span></div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

/** Single-series horizontal bars (ranking). Value at the tip, no legend. */
export function HBars({ rows, format = (v) => String(v), color = SERIES.quoted, max: maxRows = 10 }: { rows: { key: string | number; label: ReactNode; value: number; sub?: ReactNode }[]; format?: (v: number) => string; color?: string; max?: number }) {
  const shown = rows.slice(0, maxRows);
  const max = Math.max(1, ...shown.map((r) => r.value));
  return (
    <ul className="flex flex-col gap-3">
      {shown.map((r) => (
        <li key={r.key} className="group">
          <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate text-ink">{r.label}</span>
            <span className="num shrink-0 text-ink-2">{format(r.value)}</span>
          </div>
          <div className="h-2 w-full rounded-md bg-neutral-100" title={`${format(r.value)}`}>
            <div className="h-2 rounded-md transition-all" style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: color }} />
          </div>
          {r.sub ? <div className="mt-1 text-[11.5px] text-muted">{r.sub}</div> : null}
        </li>
      ))}
    </ul>
  );
}

export function StatTile({ label, value, sub, icon, tone, to }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; tone?: 'accent' | 'danger'; to?: string }) {
  const body = (
    <div className={cn('card flex h-full flex-col gap-3 p-5 transition-shadow', to && 'hover:shadow-lift')}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] text-muted">{label}</span>
        {icon ? <span className={cn('flex size-8 items-center justify-center rounded-md', tone === 'danger' ? 'bg-red-50 text-red-700' : 'bg-accent-50 text-accent-dark')}>{icon}</span> : null}
      </div>
      <div className="num text-[26px] font-semibold leading-none tracking-tight text-ink">{value}</div>
      {sub ? <div className="text-[12px] text-muted">{sub}</div> : null}
    </div>
  );
  return to ? <Link to={to} className="block">{body}</Link> : body;
}
