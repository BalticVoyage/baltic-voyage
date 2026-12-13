"use client";
import { useState } from "react";

type Point = { day: string; spent: number; planned: number };
type Labels = { spent: string; planned: string; before: string; table: string; day: string };

const W = 320;
const H = 150;
const PAD = { l: 44, r: 8, t: 10, b: 22 };
const SPENT = "#257de0";
const PLANNED = "#7a7a7a";

/** Running total spent against the running budget, one point per trip day. Hover or tap for the numbers. */
export function RunningChart({ series, locale, labels }: { series: Point[]; locale: string; labels: Labels }) {
  const [hover, setHover] = useState<number | null>(null);
  const n = series.length;
  const max = Math.max(1, ...series.map((p) => Math.max(p.spent, p.planned)));
  const step = niceStep(max / 3);
  const top = Math.ceil(max / step) * step;
  const x = (i: number) => PAD.l + (n > 1 ? (i / (n - 1)) * (W - PAD.l - PAD.r) : 0);
  const y = (v: number) => PAD.t + (1 - v / top) * (H - PAD.t - PAD.b);
  const line = (k: "spent" | "planned") => series.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[k]).toFixed(1)}`).join("");
  const eur = (v: number) => v.toLocaleString(locale, { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  const date = (i: number) => (i === 0 ? labels.before : new Date(`${series[i].day}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "UTC" }));
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const pick = (clientX: number, rect: DOMRect) => {
    const sx = ((clientX - rect.left) / rect.width) * W;
    setHover(Math.max(0, Math.min(n - 1, Math.round(((sx - PAD.l) / (W - PAD.l - PAD.r)) * (n - 1)))));
  };
  const h = hover != null ? series[hover] : null;

  return (
    <div>
      <div className="flex gap-4 text-xs text-slate-700">
        <span className="flex items-center gap-1.5">
          <svg width="18" height="6" aria-hidden>
            <line x1="0" y1="3" x2="18" y2="3" stroke={SPENT} strokeWidth="2" />
          </svg>
          {labels.spent}
        </span>
        <span className="flex items-center gap-1.5">
          <svg width="18" height="6" aria-hidden>
            <line x1="0" y1="3" x2="18" y2="3" stroke={PLANNED} strokeWidth="2" strokeDasharray="4 3" />
          </svg>
          {labels.planned}
        </span>
      </div>
      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="mt-1 w-full touch-pan-y select-none"
          role="img"
          aria-label={`${labels.spent} ${eur(series[n - 1].spent)}, ${labels.planned} ${eur(series[n - 1].planned)}`}
          onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerDown={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setHover(null)}
        >
          {ticks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="#e5e7eb" strokeWidth="1" />
              <text x={PAD.l - 4} y={y(v) + 3} textAnchor="end" fontSize="9" fill="#64748b">
                {eur(v)}
              </text>
            </g>
          ))}
          <text x={PAD.l} y={H - 6} fontSize="9" fill="#64748b">
            {date(0)}
          </text>
          {n > 1 && (
            <text x={W - PAD.r} y={H - 6} textAnchor="end" fontSize="9" fill="#64748b">
              {date(n - 1)}
            </text>
          )}
          <path d={line("planned")} fill="none" stroke={PLANNED} strokeWidth="2" strokeDasharray="4 3" strokeLinejoin="round" />
          <path d={line("spent")} fill="none" stroke={SPENT} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {h && hover != null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} stroke="#94a3b8" strokeWidth="1" />
              <circle cx={x(hover)} cy={y(h.planned)} r="4" fill={PLANNED} stroke="#fff" strokeWidth="2" />
              <circle cx={x(hover)} cy={y(h.spent)} r="4" fill={SPENT} stroke="#fff" strokeWidth="2" />
            </g>
          )}
        </svg>
        {h && hover != null && (
          <div className="pointer-events-none absolute top-0 rounded-md bg-white px-2 py-1 text-xs text-slate-800 shadow ring-1 ring-slate-200" style={{ left: `${(x(hover) / W) * 100}%`, transform: `translateX(${hover > (n - 1) / 2 ? "-105%" : "5%"})` }}>
            <p className="font-semibold">{date(hover)}</p>
            <p>
              {labels.spent}: {eur(h.spent)}
            </p>
            <p>
              {labels.planned}: {eur(h.planned)}
            </p>
          </div>
        )}
      </div>
      <details className="mt-1 text-xs text-slate-700">
        <summary className="cursor-pointer text-sky-800">{labels.table}</summary>
        <table className="mt-1 w-full text-right">
          <thead>
            <tr className="text-slate-500">
              <th className="text-left font-normal">{labels.day}</th>
              <th className="font-normal">{labels.spent}</th>
              <th className="font-normal">{labels.planned}</th>
            </tr>
          </thead>
          <tbody>
            {series.map((p, i) => (
              <tr key={p.day}>
                <td className="text-left">{date(i)}</td>
                <td>{eur(p.spent)}</td>
                <td>{eur(p.planned)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}
