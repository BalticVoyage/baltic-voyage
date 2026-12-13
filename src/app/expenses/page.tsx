import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMessages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { ExpenseForm } from "@/components/expenses/ExpenseForm";
import { CATEGORIES, ONE_OFF, summarise, toDate, type Category, type Expense } from "@/lib/expenses";
import { RunningChart } from "@/components/expenses/RunningChart";
import { CURRENCIES, ratesPerEuro } from "@/lib/fx";
import { loadSettings } from "@/lib/planData";
import { boatToday } from "@/lib/logbook";
import { deleteExpense, saveBudgets } from "./actions";

const CAT_KEY: Record<Category, `cat_${Category}`> = Object.fromEntries(CATEGORIES.map((c) => [c, `cat_${c}`])) as Record<Category, `cat_${Category}`>;

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ cat?: string; on?: string }> }) {
  const sp = await searchParams;
  const cat = CATEGORIES.includes(sp.cat as Category) ? (sp.cat as Category) : null;
  const { locale, t } = await getMessages();
  const db = await createClient();
  const [{ data: rows }, { data: budgetRows }, settings, today, fx] = await Promise.all([
    db.from("expenses").select("id, day, amount, currency, rate, eur, category, note, place").order("day", { ascending: false }).order("created_at", { ascending: false }),
    db.from("expense_budgets").select("category, eur"),
    loadSettings(db),
    boatToday(createAdminClient()),
    ratesPerEuro(),
  ]);
  const list = (rows ?? []).map((r) => ({ ...r, amount: Number(r.amount), rate: Number(r.rate), eur: Number(r.eur) })) as Expense[];
  const budgets = Object.fromEntries((budgetRows ?? []).map((b) => [b.category, Number(b.eur)])) as Partial<Record<Category, number>>;
  const todayDay = today?.day ?? new Date().toISOString().slice(0, 10);
  const start = (settings?.startDate as string) ?? "2027-06-15";
  const end = (settings?.endDate as string) ?? "2027-09-30";
  // "on" looks back at an earlier day (or ahead, to try it out before the trip).
  const asOf = sp.on && /^\d{4}-\d{2}-\d{2}$/.test(sp.on) ? sp.on : todayDay;
  const s = summarise(list, budgets, start, end, asOf);
  const sofar = toDate(list, budgets, start, end, asOf);
  const diff = sofar ? sofar.spent - sofar.planned : 0;
  const { data: log } = await db.from("log_days").select("from_name, to_name").eq("day", todayDay).maybeSingle();
  const eur = (x: number, digits = 0) => x.toLocaleString(locale, { style: "currency", currency: "EUR", maximumFractionDigits: digits, minimumFractionDigits: digits });
  const shown = cat ? list.filter((e) => e.category === cat) : list;
  const byDay = new Map<string, Expense[]>();
  for (const e of shown) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
  const pct = (a: number, b: number) => (b > 0 ? Math.min(100, (a / b) * 100) : a > 0 ? 100 : 0);
  const over = s.spent > s.budget;

  return (
    <main className="flex min-h-dvh flex-col bg-slate-100">
      <Header t={t} locale={locale} active="expenses" />
      <div className="mx-auto w-full max-w-2xl space-y-3 p-3 pb-16">
        <section className="space-y-2 rounded-xl bg-sky-900 p-4 text-white">
          <p className="text-xs text-sky-100">{t.crewOnlyCosts}</p>
          <h1 className="text-2xl font-semibold">{t.costsTitle}</h1>
          <p className="text-3xl font-bold">
            {eur(s.spent)} <span className="text-base font-normal text-sky-100">{t.ofBudget.replace("{b}", eur(s.budget))}</span>
          </p>
          <div className="h-3 overflow-hidden rounded-full bg-sky-950" role="img" aria-label={`${Math.round(pct(s.spent, s.budget))} %`}>
            <div className="h-full rounded-full" style={{ width: `${pct(s.spent, s.budget)}%`, background: over ? "#f0913a" : "#74c365" }} />
          </div>
          <p className="text-sm text-sky-100">
            {s.perDay != null && s.projected != null
              ? t.paceLine.replace("{day}", eur(s.perDay)).replace("{total}", eur(s.projected)).replace("{n}", String(s.daysSoFar))
              : t.paceBefore.replace("{n}", String(list.length))}
          </p>
        </section>

        <section className="space-y-2 rounded-xl bg-white p-4 shadow-sm" aria-labelledby="sofar">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="sofar" className="font-semibold text-slate-900">
              {sofar ? t.soFarTitle.replace("{n}", String(s.daysSoFar)).replace("{total}", String(s.tripDays)) : t.soFarBefore}
            </h2>
            <form className="flex items-center gap-1 text-xs text-slate-600">
              {cat && <input type="hidden" name="cat" value={cat} />}
              <label htmlFor="on">{t.asOfWord}</label>
              <input id="on" type="date" name="on" defaultValue={asOf} className="min-h-9 rounded-md border border-slate-300 px-1" />
              <button className="min-h-9 rounded-md bg-slate-100 px-2 font-semibold text-sky-900">{t.showWord}</button>
            </form>
          </div>
          {sofar ? (
            <>
              <p className="text-sm text-slate-700">
                <span className="text-xl font-bold text-slate-900">{eur(sofar.spent)}</span> {t.spentVsPlanned.replace("{b}", eur(sofar.planned))}
              </p>
              <p className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-semibold ${diff > 0 ? "bg-orange-50 text-orange-900" : "bg-green-50 text-green-900"}`}>
                <span aria-hidden>{diff > 0 ? "▲" : "▼"}</span>
                {(diff > 0 ? t.overSoFar : t.underSoFar).replace("{x}", eur(Math.abs(diff)))}
              </p>
              <RunningChart series={sofar.series} locale={locale} labels={{ spent: t.spentWord, planned: t.budgetSoFar, before: t.beforeTrip, table: t.showTable, day: t.dateWord }} />
              <p className="text-xs text-slate-600">{t.soFarHow}</p>
            </>
          ) : (
            <p className="text-sm text-slate-600">{t.soFarLater.replace("{date}", new Date(`${start}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "long", timeZone: "UTC" }))}</p>
          )}
        </section>

        <ExpenseForm
          categories={CATEGORIES.map((c) => ({ id: c, label: t[CAT_KEY[c]] }))}
          currencies={CURRENCIES}
          defaultCurrency={list[0]?.currency ?? (today?.tz === "Europe/Helsinki" ? "EUR" : "DKK")}
          today={todayDay}
          place={log?.to_name ?? log?.from_name ?? ""}
          labels={{
            title: t.addExpense,
            amount: t.amountWord,
            currency: t.currencyWord,
            category: t.categoryWord,
            day: t.dateWord,
            place: t.placeWord,
            note: t.noteWord,
            notePlaceholder: t.expenseNotePlaceholder,
            add: t.addExpenseButton,
            saved: t.expenseSaved,
            badAmount: t.badAmount,
            error: t.error,
          }}
        />
        <p className="px-1 text-xs text-slate-600">
          {fx.fallback ? t.ratesFallback : t.ratesNote.replace("{date}", fx.date ?? "?")} {t.ratesKept}
        </p>

        <section className="space-y-2 rounded-xl bg-white p-4 shadow-sm">
          <h2 className="font-semibold text-slate-900">{t.byCategory}</h2>
          <ul className="space-y-1">
            {s.byCategory.map((c) => (
              <li key={c.category}>
                <Link href={cat === c.category ? "/expenses" : `/expenses?cat=${c.category}#list`} aria-current={cat === c.category ? "true" : undefined} className={`block rounded-lg px-2 py-1.5 ${cat === c.category ? "bg-sky-50 ring-2 ring-sky-900" : "hover:bg-slate-50"}`}>
                  <span className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="font-semibold text-slate-900">{t[CAT_KEY[c.category]]}</span>
                    <span className="text-slate-700">
                      {eur(c.eur)} <span className="text-slate-500">/ {eur(c.budget)}</span>
                    </span>
                  </span>
                  <span className="relative mt-1 block h-2 rounded-full bg-slate-100">
                    <span className="block h-full rounded-full" style={{ width: `${pct(c.eur, c.budget)}%`, background: c.eur > c.budget ? "#dd4f3a" : "#0b4f6c" }} />
                    {sofar && !ONE_OFF.includes(c.category) && c.budget > 0 && (
                      <span className="absolute -top-1 block h-4 w-0.5 rounded bg-slate-900" style={{ left: `calc(${pct(sofar.byCategory[c.category]!.planned, c.budget)}% - 1px)` }} aria-hidden />
                    )}
                  </span>
                  {sofar && !ONE_OFF.includes(c.category) && c.budget > 0 && (
                    <span className="mt-0.5 block text-xs text-slate-600">
                      {t.catSoFar.replace("{b}", eur(sofar.byCategory[c.category]!.planned))}
                      {sofar.byCategory[c.category]!.spent > sofar.byCategory[c.category]!.planned && <span className="font-semibold text-orange-900"> · {t.overSoFar.replace("{x}", eur(sofar.byCategory[c.category]!.spent - sofar.byCategory[c.category]!.planned))}</span>}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section id="list" className="scroll-mt-3 rounded-xl bg-white p-4 shadow-sm">
          <div className="flex items-baseline justify-between gap-2 pb-1">
            <h2 className="font-semibold text-slate-900">{cat ? t[CAT_KEY[cat]] : t.allExpenses}</h2>
            {cat && (
              <Link href="/expenses#list" className="text-sm text-sky-800 underline">
                {t.showAll}
              </Link>
            )}
          </div>
          {byDay.size === 0 && <p className="text-sm text-slate-600">{t.noExpenses}</p>}
          {[...byDay.entries()].map(([day, xs]) => (
            <div key={day} className="border-t border-slate-100 py-2">
              <p className="flex justify-between text-xs font-semibold text-slate-600">
                <span>{new Date(`${day}T12:00:00Z`).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}</span>
                <span>{eur(xs.reduce((a, e) => a + e.eur, 0), 2)}</span>
              </p>
              <ul>
                {xs.map((e) => (
                  <li key={e.id} className="flex items-center gap-2 py-1 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold text-slate-900">{t[CAT_KEY[e.category]]}</span>
                      {(e.place || e.note) && <span className="block truncate text-xs text-slate-600">{[e.place, e.note].filter(Boolean).join(" · ")}</span>}
                    </span>
                    <span className="text-right">
                      <span className="block font-semibold">{eur(e.eur, 2)}</span>
                      {e.currency !== "EUR" && <span className="block text-xs text-slate-500">{e.amount.toLocaleString(locale, { style: "currency", currency: e.currency })}</span>}
                    </span>
                    <form action={deleteExpense}>
                      <input type="hidden" name="id" value={e.id} />
                      <button className="min-h-9 min-w-9 text-slate-400 hover:text-red-700" aria-label={t.remove}>
                        ×
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>

        <details className="rounded-xl bg-white p-4 shadow-sm">
          <summary className="min-h-8 cursor-pointer font-semibold text-slate-900">{t.changeBudget}</summary>
          <form action={saveBudgets} className="mt-3 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              {CATEGORIES.map((c) => (
                <label key={c} className="text-sm">
                  <span className="block text-xs text-slate-600">{t[CAT_KEY[c]]} (€)</span>
                  <input name={c} inputMode="decimal" defaultValue={String(budgets[c] ?? 0)} className="min-h-11 w-full rounded-lg border border-slate-300 px-2" />
                </label>
              ))}
            </div>
            <button className="min-h-11 w-full rounded-lg bg-sky-900 font-semibold text-white">{t.save}</button>
          </form>
        </details>

        <a href="/expenses/export" className="block text-center text-sm font-semibold text-sky-800 underline">
          {t.exportCsv}
        </a>
      </div>
    </main>
  );
}
