// Where the voyage stands right now, for the Today screen: before the start, under way on a
// stage, in harbour between stages, or home again.
import type { Stage } from "./plan";

export type Fix = { t: number; lat: number; lon: number; kn: number | null };

export type TodayStatus =
  | { phase: "before"; daysToStart: number; next: Stage | null }
  | { phase: "underway"; dayN: number; stage: Stage; doneNm: number; toGoNm: number; kn: number; eta: number | null }
  | { phase: "harbour"; dayN: number; at: string; next: Stage | null }
  | { phase: "after"; dayN: number };

/** A fix this recent and this fast means the boat is sailing. */
export const UNDERWAY_MAX_AGE_S = 45 * 60;
export const UNDERWAY_MIN_KN = 1.5;

const DAY_S = 86_400;
const dayIndex = (date: string) => Math.floor(Date.parse(`${date}T00:00:00Z`) / 1000 / DAY_S);

/**
 * `today` is the local date at the boat (YYYY-MM-DD); `progressNm` how far along the route the
 * track has come; `last` the newest GPS fix.
 */
export function todayStatus(opts: { stages: Stage[]; progressNm: number; last: Fix | null; now: number; today: string; startDate: string; endDate: string }): TodayStatus {
  const { stages, progressNm, last, now, today, startDate, endDate } = opts;
  const dayN = dayIndex(today) - dayIndex(startDate) + 1;
  const idx = stages.findIndex((s) => s.endNm > progressNm + 0.5);
  const next = idx >= 0 ? stages[idx] : null;
  if (dayN < 1) return { phase: "before", daysToStart: 1 - dayN, next: stages[0] ?? null };
  if (!next || dayIndex(today) > dayIndex(endDate) + 30) return { phase: "after", dayN };

  const moving = last != null && now - last.t <= UNDERWAY_MAX_AGE_S && (last.kn ?? 0) >= UNDERWAY_MIN_KN;
  // Under way once the boat has left the stage's harbour behind (or is moving away from it).
  if (moving && progressNm > next.startNm + 0.3) {
    const doneNm = Math.min(next.nm, Math.max(0, progressNm - next.startNm));
    const toGoNm = Math.max(0, next.nm - doneNm);
    const kn = last!.kn ?? 0;
    return { phase: "underway", dayN, stage: next, doneNm, toGoNm, kn, eta: kn > 0.5 ? Math.round(now + (toGoNm / kn) * 3600) : null };
  }
  const at = idx > 0 ? stages[idx - 1].to.name : next.from.name;
  return { phase: "harbour", dayN, at, next };
}

/** The current time in unix seconds (kept out of components, which must render the same twice). */
export const nowS = () => Math.floor(Date.now() / 1000);
