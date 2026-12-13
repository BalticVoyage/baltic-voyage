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
  // One-off costs are not a daily pace.
  const oneOff: Category[] = ["boat", "insurance", "travel"];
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
