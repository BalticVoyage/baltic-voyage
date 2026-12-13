// Expense categories and totals (pure, tested).
export const CATEGORIES = ["harbour", "fuel", "canal", "food", "eating_out", "baby", "travel", "boat", "insurance", "sights", "other"] as const;
export type Category = (typeof CATEGORIES)[number];
export type Expense = { id: string; day: string; amount: number; currency: string; rate: number; eur: number; category: Category; note: string; place: string | null };

export type CategoryTotal = { category: Category; eur: number; budget: number; count: number };
export type ExpenseSummary = { spent: number; budget: number; byCategory: CategoryTotal[]; perDay: number | null; projected: number | null; daysSoFar: number; tripDays: number };

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;

/**
 * Totals per category against the budget, and a projection for the whole trip.
 * Spending before the start (getting the boat ready, insurance, wedding flights) counts in full
 * but not in the daily pace; the pace counts only days of the trip itself.
 */
export function summarise(list: Expense[], budgets: Partial<Record<Category, number>>, start: string, end: string, today: string): ExpenseSummary {
  const byCategory = CATEGORIES.map((category) => {
    const xs = list.filter((e) => e.category === category);
    return { category, eur: round(xs.reduce((a, e) => a + e.eur, 0)), budget: budgets[category] ?? 0, count: xs.length };
  });
  const spent = round(list.reduce((a, e) => a + e.eur, 0));
  const tripDays = days(start, end);
  const daysSoFar = today < start ? 0 : Math.min(tripDays, days(start, today));
  const oneOff = ONE_OFF;
  const daily = list.filter((e) => e.day >= start && e.day <= end && !oneOff.includes(e.category)).reduce((a, e) => a + e.eur, 0);
  const fixed = list.filter((e) => e.day < start || e.day > end || oneOff.includes(e.category)).reduce((a, e) => a + e.eur, 0);
  const perDay = daysSoFar >= 3 ? round(daily / daysSoFar) : null;
  return {
    spent,
    budget: round(Object.values(budgets).reduce((a, b) => a + (b ?? 0), 0)),
    byCategory,
    perDay,
    projected: perDay != null ? round(fixed + perDay * tripDays) : null,
    daysSoFar,
    tripDays,
  };
}

/** Costs that come once (or a few times) instead of every day: not part of the daily pace or the daily budget. */
export const ONE_OFF: readonly Category[] = ["boat", "insurance", "travel"];

export type ToDate = {
  /** What was spent up to and including `today`. */
  spent: number;
  /** What the budget allows by `today`: daily categories in proportion to the days gone, one-off costs as paid (up to their budget). */
  planned: number;
  byCategory: Partial<Record<Category, { spent: number; planned: number }>>;
  /** Running totals: index 0 is before the start, then one point per trip day up to `today`. */
  series: { day: string; spent: number; planned: number }[];
};

const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);

/** Spent so far against what the budget allowed by this day of the trip. Null before the trip starts. */
export function toDate(list: Expense[], budgets: Partial<Record<Category, number>>, start: string, end: string, today: string): ToDate | null {
  if (today < start) return null;
  const tripDays = days(start, end);
  const gone = Math.min(tripDays, days(start, today));
  const dailyBudget = CATEGORIES.filter((c) => !ONE_OFF.includes(c)).reduce((a, c) => a + (budgets[c] ?? 0), 0);
  const upTo = (day: string) => list.filter((e) => e.day <= day);
  const oneOffPlanned = (xs: Expense[]) => ONE_OFF.reduce((a, c) => a + Math.min(budgets[c] ?? 0, xs.filter((e) => e.category === c).reduce((s, e) => s + e.eur, 0)), 0);
  const series = Array.from({ length: gone + 1 }, (_, d) => {
    const day = d === 0 ? addDays(start, -1) : addDays(start, d - 1);
    const xs = upTo(day);
    return { day, spent: round(xs.reduce((a, e) => a + e.eur, 0)), planned: round((dailyBudget * d) / tripDays + oneOffPlanned(xs)) };
  });
  const last = addDays(start, gone - 1);
  const xs = upTo(last);
  const byCategory = Object.fromEntries(
    CATEGORIES.map((c) => {
      const spent = xs.filter((e) => e.category === c).reduce((a, e) => a + e.eur, 0);
      const planned = ONE_OFF.includes(c) ? Math.min(budgets[c] ?? 0, spent) : ((budgets[c] ?? 0) * gone) / tripDays;
      return [c, { spent: round(spent), planned: round(planned) }];
    }),
  );
  const at = series[series.length - 1];
  return { spent: at.spent, planned: at.planned, byCategory, series };
}

const round = (x: number) => Math.round(x * 100) / 100;

/** "12,50" or "12.50" or "1 234,5" → 12.5 (null when not a positive number). */
export function parseAmount(raw: string): number | null {
  let s = raw.trim().replace(/[\s']/g, "");
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) && n > 0 && n < 1e7 ? Math.round(n * 100) / 100 : null;
}

export const toCsv = (list: Expense[]) =>
  ["day,category,amount,currency,rate_per_eur,eur,place,note", ...list.map((e) => [e.day, e.category, e.amount.toFixed(2), e.currency, e.rate, e.eur.toFixed(2), e.place ?? "", e.note].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))].join("\n");
