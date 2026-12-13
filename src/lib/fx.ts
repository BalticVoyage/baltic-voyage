import "server-only";
// Exchange rates (units per euro) from the European Central Bank via Frankfurter (free, no key),
// saved once a day; fixed fallback rates when it can't be reached.
import { createAdminClient } from "./supabase/admin";
import { getState, setState } from "./cronState";

export const CURRENCIES = ["EUR", "DKK", "SEK", "PLN", "NOK", "CHF", "GBP", "USD"] as const;
export type Currency = (typeof CURRENCIES)[number];
const FALLBACK: Record<Currency, number> = { EUR: 1, DKK: 7.46, SEK: 11.2, PLN: 4.3, NOK: 11.6, CHF: 0.94, GBP: 0.85, USD: 1.08 };
type Saved = { at: number; date: string; rates: Partial<Record<Currency, number>> };

export async function ratesPerEuro(): Promise<{ rates: Record<Currency, number>; date: string | null; fallback: boolean }> {
  const db = createAdminClient();
  const saved = await getState<Saved>(db, "fx");
  if (saved && Date.now() / 1000 - saved.at < 20 * 3600) return { rates: { ...FALLBACK, ...saved.rates, EUR: 1 }, date: saved.date, fallback: false };
  try {
    const res = await fetch(`https://api.frankfurter.dev/v1/latest?base=EUR&symbols=${CURRENCIES.filter((c) => c !== "EUR").join(",")}`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`rates ${res.status}`);
    const body = (await res.json()) as { date: string; rates: Partial<Record<Currency, number>> };
    await setState(db, "fx", { at: Date.now() / 1000, date: body.date, rates: body.rates });
    return { rates: { ...FALLBACK, ...body.rates, EUR: 1 }, date: body.date, fallback: false };
  } catch (e) {
    console.warn("exchange rates failed", (e as Error).message);
    if (saved) return { rates: { ...FALLBACK, ...saved.rates, EUR: 1 }, date: saved.date, fallback: false };
    return { rates: FALLBACK, date: null, fallback: true };
  }
}
