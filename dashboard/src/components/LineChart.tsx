import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { fmt, shortDate } from '../scales';
import type { Row } from '../types';

export interface Series {
  key: string;
  label: string;
  color: string;
  width?: number;
}

export interface Band {
  low: string;
  high: string;
  color: string;
  label: string;
}

interface Props {
  rows: Row[];
  x: string;
  series: Series[];
  band?: Band;
  unit: string;
  height?: number;
  guide?: { value: number; label: string };
  ariaLabel: string;
}

const M = { top: 12, right: 12, bottom: 26, left: 36 };

function niceTicks(min: number, max: number, count = 4): number[] {
  const span = max - min || 1;
  const raw = span / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= max + step / 2; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(600);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => entry && setWidth(Math.max(240, entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** A small time-series chart: optional min–max band, 2px lines, crosshair + tooltip on hover/focus. */
export function LineChart({ rows, x, series, band, unit, height = 220, guide, ariaLabel }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const innerW = width - M.left - M.right;
  const innerH = height - M.top - M.bottom;

  const { yTicks, sx, sy } = useMemo(() => {
    const values: number[] = [];
    for (const r of rows) {
      for (const s of series) { const v = num(r[s.key]); if (v !== null) values.push(v); }
      if (band) for (const k of [band.low, band.high]) { const v = num(r[k]); if (v !== null) values.push(v); }
    }
    if (guide) values.push(guide.value);
    const lo = values.length ? Math.min(...values) : 0;
    const hi = values.length ? Math.max(...values) : 1;
    const pad = (hi - lo) * 0.08 || 1;
    const ticks = niceTicks(Math.max(0, lo - pad) === 0 && lo >= 0 ? 0 : lo - pad, hi + pad);
    const y0 = ticks[0] ?? lo;
    const y1 = ticks.at(-1) ?? hi;
    return {
      yTicks: ticks,
      sx: (i: number) => M.left + (rows.length <= 1 ? innerW / 2 : (i / (rows.length - 1)) * innerW),
      sy: (v: number) => M.top + innerH - ((v - y0) / (y1 - y0 || 1)) * innerH,
    };
  }, [rows, series, band, guide, innerW, innerH]);

  const path = (key: string) => {
    let d = '';
    rows.forEach((r, i) => {
      const v = num(r[key]);
      if (v === null) return;
      d += `${d ? 'L' : 'M'}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`;
    });
    return d;
  };

  const bandPath = band
    ? (() => {
        const top = rows.map((r, i) => [sx(i), num(r[band.high])] as const).filter(([, v]) => v !== null);
        const bottom = rows.map((r, i) => [sx(i), num(r[band.low])] as const).filter(([, v]) => v !== null).reverse();
        if (!top.length) return '';
        return `M${top.map(([px, v]) => `${px.toFixed(1)},${sy(v as number).toFixed(1)}`).join('L')}L${bottom
          .map(([px, v]) => `${px.toFixed(1)},${sy(v as number).toFixed(1)}`)
          .join('L')}Z`;
      })()
    : '';

  const xTickEvery = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor(innerW / 70))));

  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const i = Math.round((px / rect.width) * (rows.length - 1));
    setHover(Math.min(rows.length - 1, Math.max(0, i)));
  };

  const hovered = hover === null ? undefined : rows[hover];
  const tipLeft = hover === null ? 0 : sx(hover);

  return (
    <div className="chart" ref={ref}>
      <svg width={width} height={height} role="img" aria-label={ariaLabel}>
        {yTicks.map((t) => (
          <g key={t}>
            <line className="grid" x1={M.left} x2={width - M.right} y1={sy(t)} y2={sy(t)} />
            <text className="axis" x={M.left - 6} y={sy(t)} dy="0.32em" textAnchor="end">{fmt(t)}</text>
          </g>
        ))}
        {rows.map((r, i) =>
          i % xTickEvery === 0 ? (
            <text key={String(r[x])} className="axis" x={sx(i)} y={height - 8} textAnchor="middle">
              {shortDate(String(r[x]))}
            </text>
          ) : null,
        )}
        {band && <path d={bandPath} fill={band.color} opacity={0.28} />}
        {guide && <line className="guide" x1={M.left} x2={width - M.right} y1={sy(guide.value)} y2={sy(guide.value)} />}
        {series.map((s) => (
          <path key={s.key} d={path(s.key)} fill="none" stroke={s.color} strokeWidth={s.width ?? 2} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {guide && (
          <text className="axis guide-label" x={M.left + 4} y={sy(guide.value) - 4}>
            {guide.label}
          </text>
        )}
        {hover !== null && hovered && (
          <g>
            <line className="crosshair" x1={tipLeft} x2={tipLeft} y1={M.top} y2={M.top + innerH} />
            {series.map((s) => {
              const v = num(hovered[s.key]);
              return v === null ? null : <circle key={s.key} cx={tipLeft} cy={sy(v)} r={4} fill={s.color} stroke="#fbfaf6" strokeWidth={2} />;
            })}
          </g>
        )}
        <rect
          x={M.left}
          y={M.top}
          width={innerW}
          height={innerH}
          fill="transparent"
          tabIndex={0}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
          onFocus={() => setHover(rows.length - 1)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? rows.length) - 1));
            if (e.key === 'ArrowRight') setHover((h) => Math.min(rows.length - 1, (h ?? -1) + 1));
          }}
        />
      </svg>
      {hovered && (
        <div className="tooltip" style={{ left: Math.min(Math.max(tipLeft, 70), width - 70) }} role="status">
          <div className="tooltip-date">{shortDate(String(hovered[x]))}</div>
          {band && (
            <div className="tooltip-row">
              <span className="key key-band" style={{ background: band.color }} />
              <strong>{fmt(hovered[band.low])}–{fmt(hovered[band.high])} {unit}</strong>
              <span>{band.label}</span>
            </div>
          )}
          {series.map((s) => (
            <div className="tooltip-row" key={s.key}>
              <span className="key" style={{ background: s.color }} />
              <strong>{fmt(hovered[s.key])} {unit}</strong>
              <span>{s.label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ChartLegend({ series, band }: { series: Series[]; band?: Band }) {
  return (
    <ul className="chart-legend">
      {band && (
        <li><span className="key key-band" style={{ background: band.color }} />{band.label}</li>
      )}
      {series.map((s) => (
        <li key={s.key}><span className="key" style={{ background: s.color, height: s.width ?? 2 }} />{s.label}</li>
      ))}
    </ul>
  );
}
