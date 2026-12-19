"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Locale, Messages } from "@/lib/i18n";
import { REACH_NM, WAY_MAX_NM, reachOptions, type NearbyData, type Option } from "@/lib/nearby";
import { WaterMap, tilesAround, waysFrom, type WaterIndex, type WayResult } from "@/lib/water";
import { compass, weatherAt, type Verdict } from "@/lib/weather";
import { haversineNm } from "@/lib/track";
import { clockAt, tzFor } from "@/lib/tz";
import { reasonText } from "@/app/weather/ui";
import { COMFORT_DOT, WindRose, comfortText } from "@/components/SailPlan";

export type NearbyLabels = Pick<Messages, Extract<keyof Messages, `nb${string}` | `td${string}` | `r${Capitalize<string>}`>>;

const STORE = "nearby-v1";
const SHOWN = 8;
const DOT: Record<Verdict, string> = { go: "#1f7a63", caution: "#a86d0a", nogo: "#b23a2a", unknown: "#4a5d78" };
const WORD: Record<Verdict, keyof NearbyLabels> = { go: "tdGood", caution: "tdPossible", nogo: "tdOver", unknown: "tdHarbourDay" };

/** Water tiles already loaded (they are small and never change between deploys). */
const tileStore = new Map<string, Uint8Array>();
let waterIndex: Promise<WaterIndex | null> | null = null;

async function waterAround(p: { lat: number; lon: number }): Promise<WaterMap | null> {
  waterIndex ??= fetch("/water/index.json")
    .then((r) => (r.ok ? (r.json() as Promise<WaterIndex>) : null))
    .catch(() => null);
  const ix = await waterIndex;
  if (!ix) {
    waterIndex = null; // try again next time
    return null;
  }
  const keys = tilesAround(p, WAY_MAX_NM * 0.8, ix).filter((k) => !tileStore.has(k));
  await Promise.all(
    keys.map((k) =>
      fetch(`/water/${k}.bin`)
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((b) => b && tileStore.set(k, new Uint8Array(b)))
        .catch(() => {}),
    ),
  );
  return new WaterMap(ix, tileStore);
}

type Pos = { lat: number; lon: number; t: number; from: "boat" | "phone" | "start" };

const dur = (h: number) => `${Math.floor(h)} h ${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
/** Server and browser compute sines a hair apart: round SVG coordinates so both render the same. */
const r2 = (x: number) => Math.round(x * 100) / 100;
const nm1 = (x: number) => (x < 10 ? (Math.round(x * 10) / 10).toLocaleString() : String(Math.round(x)));

/** Where can we go: from the boat (or this phone's GPS), every harbour within 30 nm, quickest first. */
export function Nearby({ data: fresh, L, locale = "en" }: { data: NearbyData | null; L: NearbyLabels; locale?: Locale }) {
  const [data, setData] = useState(fresh);
  const [online, setOnline] = useState(true);
  const [now, setNow] = useState(() => fresh?.builtAt ?? 0);
  const [phone, setPhone] = useState<Pos | null>(null);
  const [usePhone, setUsePhone] = useState(false);
  const [gpsDenied, setGpsDenied] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [hasGps, setHasGps] = useState(false);
  const asking = useRef(false);

  // Keep a copy on the phone; offline, use whichever copy is newer.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? "null") as NearbyData | null;
      if (fresh && (!saved || fresh.builtAt >= saved.builtAt)) localStorage.setItem(STORE, JSON.stringify(fresh));
      // The saved copy only exists on the phone, so it can only be read after the first render.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      else if (saved) setData(saved);
    } catch {}
    const tick = () => setNow(Math.floor(Date.now() / 1000));
    tick();
    const id = setInterval(tick, 60_000);
    setHasGps("geolocation" in navigator);
    const on = () => setOnline(navigator.onLine);
    on();
    addEventListener("online", on);
    addEventListener("offline", on);
    // Use the phone's GPS straight away when it is already allowed (it works without a connection).
    navigator.permissions
      ?.query({ name: "geolocation" })
      .then((p) => p.state === "granted" && setUsePhone(true))
      .catch(() => {});
    return () => {
      clearInterval(id);
      removeEventListener("online", on);
      removeEventListener("offline", on);
    };
  }, [fresh]);

  useEffect(() => {
    if (!usePhone || !("geolocation" in navigator)) return;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        setGpsDenied(false);
        setPhone({ lat: p.coords.latitude, lon: p.coords.longitude, t: Math.floor(p.timestamp / 1000), from: "phone" });
      },
      (e) => {
        if (e.code === e.PERMISSION_DENIED) {
          setGpsDenied(true);
          setUsePhone(false);
        }
      },
      { enableHighAccuracy: true, maximumAge: 60_000, timeout: 30_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [usePhone]);

  // Online with the phone's GPS somewhere else than the saved forecast: fetch the forecast for here.
  useEffect(() => {
    if (!usePhone || !phone || !online || asking.current) return;
    const c = data?.forecast?.points[0];
    if (c && haversineNm(phone.lat, phone.lon, c.lat, c.lon) < 8) return;
    asking.current = true;
    fetch(`/nearby/data?lat=${phone.lat.toFixed(4)}&lon=${phone.lon.toFixed(4)}`)
      .then((r) => (r.ok ? (r.json() as Promise<NearbyData | null>) : null))
      .then((d) => {
        if (!d) return;
        setData(d);
        try {
          localStorage.setItem(STORE, JSON.stringify(d));
        } catch {}
      })
      .catch(() => {})
      .finally(() => (asking.current = false));
  }, [usePhone, phone, online, data]);

  const start = data?.harbours.find((h) => h.kind === "route");
  const pos: Pos | null = usePhone && phone ? phone : data?.boat ? { ...data.boat, from: "boat" } : start ? { lat: start.lat, lon: start.lon, t: data!.builtAt, from: "start" } : null;
  // The ways by water from here: worked out again when we have moved a few hundred metres.
  const [ways, setWays] = useState<{ at: { lat: number; lon: number }; map: Map<string, WayResult> } | null>(null);
  const wayKey = pos && data ? `${pos.lat.toFixed(3)},${pos.lon.toFixed(3)},${data.harbours.length}` : "";
  useEffect(() => {
    if (!pos || !data) return;
    let stop = false;
    const at = { lat: pos.lat, lon: pos.lon };
    waterAround(at).then((map) => {
      if (stop || !map) return;
      const near = data.harbours.filter((h) => haversineNm(at.lat, at.lon, h.lat, h.lon) <= REACH_NM);
      setWays({ at, map: waysFrom(map, at, near, WAY_MAX_NM) });
    });
    return () => {
      stop = true;
    };
  }, [wayKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const waysHere = ways && pos && haversineNm(ways.at.lat, ways.at.lon, pos.lat, pos.lon) < 0.3 ? ways.map : undefined;
  const options = useMemo(() => (data && pos && now ? reachOptions(data, pos, now, waysHere) : []), [data, pos?.lat, pos?.lon, now, waysHere]); // eslint-disable-line react-hooks/exhaustive-deps
  const outside = options.length > 0 && options.every((o) => o.water === "nodata");
  const tz = pos ? tzFor(pos.lat, pos.lon) : "Europe/Copenhagen";
  const wind = data?.forecast && now ? weatherAt(data.forecast, data.forecast.points[0], now) : null;
  const anyRun = options.some((o) => o.run);
  const when = (u: number) => new Date(u * 1000).toLocaleString(locale, { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz });
  const shown = all ? options : options.slice(0, SHOWN);

  return (
    <main className="with-tabs flex min-h-dvh flex-col">
      <div className="mx-auto flex w-full max-w-2xl flex-col px-5 pt-[22px] pb-8">
        <h1 className="font-serif text-[38px] leading-none font-semibold">{L.nbTitle}</h1>
        {!data || !pos ? (
          <p className="mt-4 rounded-2xl bg-rest-pale p-4">{L.nbNoData}</p>
        ) : (
          <>
            <p className="mt-2 text-[15px] text-muted">{L.nbIntro}</p>

            {!online && <p className="mt-4 rounded-2xl bg-caution-pale p-4 text-[15px] text-caution">{L.nbOffline.replace("{when}", when(data.builtAt))}</p>}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <p className="text-[15px] font-bold">
                {pos.from === "phone" ? L.nbFromPhone.replace("{time}", clockAt(pos.t, tz)) : pos.from === "boat" ? L.nbFromBoat.replace("{time}", when(pos.t)) : L.nbFromStart.replace("{h}", start?.name ?? "")}
              </p>
              {hasGps && (
                <button type="button" onClick={() => setUsePhone(!usePhone)} className="min-h-11 text-sm font-bold text-magenta underline underline-offset-2">
                  {usePhone ? L.nbUseBoat : L.nbUsePhone}
                </button>
              )}
            </div>
            {gpsDenied && <p className="mt-1 text-sm text-nogo">{L.nbGpsDenied}</p>}

            <Plot options={shown} wind={wind} next={data.next} pos={pos} open={open} setOpen={setOpen} L={L} locale={locale} />

            {!waysHere && options.length > 0 && <p className="mt-3 text-sm text-muted">{L.nbWaysLoading}</p>}
            {outside && <p className="mt-3 rounded-2xl bg-rest-pale p-4 text-[15px]">{L.nbOutside}</p>}
            {!anyRun && options.length > 0 && <p className="mt-3 rounded-2xl bg-rest-pale p-4 text-[15px]">{L.nbNoForecast}</p>}
            {options.length === 0 && <p className="mt-3 rounded-2xl bg-rest-pale p-4 text-[15px]">{L.nbNone}</p>}

            <ol className="mt-4 border-b border-hair">
              {shown.map((o, i) => (
                <Row key={o.h.id} o={o} n={i + 1} isNext={!!data.next && data.next.name === o.h.name} open={open === o.h.id} toggle={() => setOpen(open === o.h.id ? null : o.h.id)} tz={tz} L={L} locale={locale} />
              ))}
            </ol>
            {!all && options.length > SHOWN && (
              <button type="button" onClick={() => setAll(true)} className="mt-3 min-h-11 self-start rounded-full border border-rule px-5 text-sm font-bold">
                {L.nbMore.replace("{n}", String(options.length - SHOWN))}
              </button>
            )}

            <p className="mt-5 text-[13px] text-muted">{L.nbDirect}</p>
            {data.forecast?.fetchedAt && <p className="mt-1 text-[13px] text-muted">{L.nbSaved.replace("{when}", when(data.forecast.fetchedAt))}</p>}
          </>
        )}
      </div>
    </main>
  );
}

function Row({ o, n, isNext, open, toggle, tz, L, locale }: { o: Option; n: number; isNext: boolean; open: boolean; toggle: () => void; tz: string; L: NearbyLabels; locale: Locale }) {
  const r = o.run;
  const v: Verdict = r?.verdict ?? "unknown";
  const dir = compass(o.brg, locale as "en");
  const line = r
    ? L.nbLine.replace("{verdict}", String(L[WORD[v]])).replace("{nm}", nm1(o.sailNm)).replace("{dir}", dir).replace("{time}", clockAt(r.arrival, tz))
    : L.nbLineNoRun.replace("{nm}", nm1(o.sailNm)).replace("{dir}", dir);
  const tags = [
    isNext ? L.nbNext : o.onRoute ? L.nbOnRoute : null,
    o.back ? L.nbBack : null,
    r?.pointOfSail === "downwind" ? L.nbDownwind : r?.pointOfSail === "upwind" ? L.nbUpwind : null,
    o.water === "blocked" ? L.nbNoWay : o.way && o.sailNm > o.nm * 1.2 && o.sailNm - o.nm > 1.5 ? L.nbAround.replace("{n}", nm1(o.nm)) : null,
    o.h.kind === "backup" && o.h.depthM == null ? L.nbNoDepth : null,
  ].filter((x): x is string => !!x);
  const c = r?.comfort ? comfortText(r.comfort, L) : null;
  const why = r && (r.nogo.length || r.caution.length) ? [...r.nogo, ...r.caution].slice(0, 2).map((x) => reasonText(x, L as unknown as Messages)).join(", ") : null;
  const plan = (r?.sailPlan ?? []).map((g) => ({ ...g, start: clockAt(g.start, tz), end: clockAt(g.end, tz), min: Math.round((g.end - g.start) / 60) }));
  return (
    <li id={`h-${o.h.id}`} className="scroll-mt-4 border-t border-hair">
      <button type="button" onClick={toggle} aria-expanded={open} className="flex w-full items-start gap-3 py-3.5 text-left">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold text-white tabular-nums" style={{ background: DOT[v] }}>
          {n}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className="truncate font-serif text-[20px] italic">{o.h.name}</span>
            {r && <span className="shrink-0 text-[15px] font-bold tabular-nums">{L.nbAbout.replace("{d}", dur(r.hours))}</span>}
          </span>
          <span className="block text-[15px]">{line}</span>
          {(c || why) && (
            <span className="mt-0.5 flex items-center gap-1.5 text-sm text-muted">
              {c && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: COMFORT_DOT[c.level] }} aria-hidden="true" />}
              {[c && `${c.word}: ${c.detail}`, why].filter(Boolean).join(". ")}
            </span>
          )}
          {tags.length > 0 && (
            <span className="mt-1.5 flex flex-wrap gap-1.5">
              {tags.map((x) => (
                <span key={x} className="rounded-full bg-mist px-2.5 py-0.5 text-[12px] font-bold text-ink">
                  {x}
                </span>
              ))}
            </span>
          )}
        </span>
      </button>
      {open && (
        <div className="pb-4 pl-10">
          {r && plan.length > 0 && <WindRose plan={plan} motorMin={Math.round((r.motorHours * 60) / 10) * 10} totalMin={Math.round(r.hours * 60)} dur={dur(r.hours)} L={L} />}
          <p className="mt-3 text-sm text-muted">
            {o.h.kind === "backup" ? `${L.nbBackup}. ` : ""}
            {o.h.depthM != null ? L.nbDepth.replace("{d}", (Math.round(o.h.depthM * 10) / 10).toLocaleString()) : o.h.kind === "backup" ? L.nbNoDepth : ""}
          </p>
          <a href={`https://www.openstreetmap.org/?mlat=${o.h.lat}&mlon=${o.h.lon}#map=14/${o.h.lat}/${o.h.lon}`} target="_blank" rel="noreferrer" className="mt-1 inline-flex min-h-11 items-center text-sm font-bold text-magenta">
            OpenStreetMap
          </a>
        </div>
      )}
    </li>
  );
}

const bearingTo = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const R = Math.PI / 180;
  const y = Math.sin((b.lon - a.lon) * R) * Math.cos(b.lat * R);
  const x = Math.cos(a.lat * R) * Math.sin(b.lat * R) - Math.sin(a.lat * R) * Math.cos(b.lat * R) * Math.cos((b.lon - a.lon) * R);
  return (Math.atan2(y, x) / R + 360) % 360;
};

/** Nudge dots apart that would sit on top of each other (the plot is a sketch, not a chart). */
function spread(pts: (readonly [number, number])[], gap = 21): [number, number][] {
  const p = pts.map(([x, y]) => [x, y] as [number, number]);
  for (let pass = 0; pass < 30; pass++) {
    let moved = false;
    for (let i = 0; i < p.length; i++)
      for (let j = i + 1; j < p.length; j++) {
        const dx = p[j][0] - p[i][0];
        const dy = p[j][1] - p[i][1];
        const d = Math.hypot(dx, dy);
        if (d >= gap) continue;
        const ux = d > 0.01 ? dx / d : Math.cos(j);
        const uy = d > 0.01 ? dy / d : Math.sin(j);
        const push = (gap - d) / 2;
        p[i][0] -= ux * push;
        p[i][1] -= uy * push;
        p[j][0] += ux * push;
        p[j][1] += uy * push;
        moved = true;
      }
    if (!moved) break;
  }
  return p;
}

/**
 * The plotting sheet: us in the middle, north up, rings every 10 nm, each harbour by direction and
 * distance in its verdict colour, where the wind comes from and which way our route goes.
 */
function Plot({ options, wind, next, pos, open, setOpen, L, locale }: { options: Option[]; wind: { wind: number; dir: number } | null; next: NearbyData["next"]; pos: Pos; open: string | null; setOpen: (id: string) => void; L: NearbyLabels; locale: Locale }) {
  const R = 132;
  const at = (brg: number, nm: number) => {
    const r = (Math.min(nm, REACH_NM) / REACH_NM) * R;
    const a = (brg * Math.PI) / 180;
    return [r2(Math.sin(a) * r), r2(-Math.cos(a) * r)] as const;
  };
  const toNext = next ? (() => {
    const y = Math.sin(((next.lon - pos.lon) * Math.PI) / 180) * Math.cos((next.lat * Math.PI) / 180);
    const x = Math.cos((pos.lat * Math.PI) / 180) * Math.sin((next.lat * Math.PI) / 180) - Math.sin((pos.lat * Math.PI) / 180) * Math.cos((next.lat * Math.PI) / 180) * Math.cos(((next.lon - pos.lon) * Math.PI) / 180);
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  })() : null;
  const select = (id: string) => {
    setOpen(id);
    requestAnimationFrame(() => document.getElementById(`h-${id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  };
  const windTxt = wind ? L.nbWind.replace("{dir}", compass(wind.dir, locale as "en")).replace("{kn}", String(Math.round(wind.wind))) : null;
  return (
    <figure className="mt-4">
      <div className="rounded-[20px] bg-mist px-2 py-3">
        <svg viewBox="-160 -160 320 320" className="mx-auto block w-full max-w-[380px]" role="img" aria-label={`${L.nbPlotNote}${windTxt ? ` ${windTxt}.` : ""}`}>
          {[10, 20, 30].map((nm) => (
            <g key={nm}>
              <circle r={(nm / REACH_NM) * R} fill="none" stroke="#c9d5e2" strokeWidth={nm === 30 ? 1.25 : 0.75} />
              <text x={r2((nm / REACH_NM) * R * 0.707 + 3)} y={r2(-(nm / REACH_NM) * R * 0.707 - 3)} fontSize="9" fill="#4a5d78">
                {nm}
              </text>
            </g>
          ))}
          {Array.from({ length: 36 }, (_, i) => {
            const a = (i * 10 * Math.PI) / 180;
            const long = i % 9 === 0;
            const e = R + (long ? 9 : 4);
            return <line key={i} x1={r2(Math.sin(a) * R)} y1={r2(-Math.cos(a) * R)} x2={r2(Math.sin(a) * e)} y2={r2(-Math.cos(a) * e)} stroke="#4a5d78" strokeWidth={long ? 1.25 : 0.6} />;
          })}
          <text x="0" y={-R - 13} textAnchor="middle" fontSize="11" fontWeight="700" fill="#13294b">
            N
          </text>

          {toNext != null && (
            <line x1="0" y1="0" x2={at(toNext, REACH_NM)[0]} y2={at(toNext, REACH_NM)[1]} stroke="#a3176b" strokeWidth="1.5" strokeDasharray="5 4" opacity="0.7" />
          )}

          {wind && (
            <g transform={`rotate(${wind.dir})`}>
              {/* Where the wind comes from: an arrow from the rim towards us. */}
              <line x1="0" y1={-R + 4} x2="0" y2={-R + 30} stroke="#13294b" strokeWidth="2" />
              <path d={`M -5 ${-R + 24} L 0 ${-R + 33} L 5 ${-R + 24} Z`} fill="#13294b" />
            </g>
          )}

          {(() => {
            const o = options.find((x) => x.h.id === open);
            if (!o?.way) return null;
            const d = o.way.pts
              .map((p, i) => {
                const [x, y] = at(i === 0 ? 0 : bearingTo(pos, p), i === 0 ? 0 : haversineNm(pos.lat, pos.lon, p.lat, p.lon));
                return `${i ? "L" : "M"}${x} ${y}`;
              })
              .join(" ");
            return <path d={d} fill="none" stroke={DOT[o.run?.verdict ?? "unknown"]} strokeWidth="2" strokeLinejoin="round" opacity="0.85" />;
          })()}
          {spread(options.map((o) => at(o.brg, o.nm))).map(([x, y], i) => {
            const o = options[i];
            const v = o.run?.verdict ?? "unknown";
            const on = open === o.h.id;
            return (
              <g key={o.h.id} transform={`translate(${r2(x)} ${r2(y)})`} onClick={() => select(o.h.id)} className="cursor-pointer">
                {on && <circle r="14" fill="none" stroke={DOT[v]} strokeWidth="2" />}
                <circle r="9.5" fill={DOT[v]} stroke="#fff" strokeWidth="1.5" />
                <text y="3.5" textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff">
                  {i + 1}
                </text>
              </g>
            );
          })}

          <circle r="5" fill="#a3176b" stroke="#fff" strokeWidth="2" />
        </svg>
      </div>
      <figcaption className="mt-2 flex flex-wrap justify-between gap-x-4 text-[13px] text-muted">
        <span>{L.nbPlotNote}</span>
        {windTxt && <span className="font-bold text-ink">{windTxt}</span>}
      </figcaption>
    </figure>
  );
}
