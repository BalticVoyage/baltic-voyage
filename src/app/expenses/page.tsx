import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMessages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { CrewTabs } from "@/components/CrewTabs";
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

  return (
    <main className="with-tabs flex min-h-dvh flex-col bg-white">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-5 pt-4 pb-6">
        <CrewTabs t={t} active="costs" />
        <header>
          <p className="text-[13px] text-muted">
            {sofar ? t.dayNofM.replace("{n}", String(s.daysSoFar)).replace("{m}", String(s.tripDays)) : t.crewOnlyCosts}
          </p>
          <h1 className="mt-0.5 font-sans text-[44px] leading-[1.05] font-bold">{eur(sofar ? sofar.spent : s.spent)}</h1>
          <p className="mt-1 text-[15px]">{sofar ? t.spentVsPlanned.replace("{b}", eur(sofar.planned)) : t.ofBudget.replace("{b}", eur(s.budget))}</p>
          <p className="mt-1 text-sm text-muted">
            {s.perDay != null && s.projected != null
              ? t.paceLine.replace("{day}", eur(s.perDay)).replace("{total}", eur(s.projected)).replace("{n}", String(s.daysSoFar))
              : t.paceBefore.replace("{n}", String(list.length))}
          </p>
        </header>

        <section className="flex flex-col gap-2" aria-labelledby="sofar">
          <div className="flex items-center justify-between gap-2">
            <h2 id="sofar" className="text-[22px] font-semibold">
              {sofar ? t.soFarTitle.replace("{n}", String(s.daysSoFar)).replace("{total}", String(s.tripDays)) : t.soFarBefore}
            </h2>
            {sofar && (
              <span className={`rounded-full px-2.5 py-1 text-[13px] font-bold whitespace-nowrap ${diff > 0 ? "bg-caution-pale text-caution" : "bg-go-pale text-go"}`}>
                {(diff > 0 ? t.overSoFar : t.underSoFar).replace("{x}", eur(Math.abs(diff)))}
              </span>
            )}
          </div>
          {sofar ? (
            <>
              <RunningChart series={sofar.series} locale={locale} labels={{ spent: t.spentWord, planned: t.budgetSoFar, before: t.beforeTrip, table: t.showTable, day: t.dateWord }} />
              <p className="text-xs text-muted">{t.soFarHow}</p>
            </>
          ) : (
            <p className="text-sm text-muted">{t.soFarLater.replace("{date}", new Date(`${start}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "long", timeZone: "UTC" }))}</p>
          )}
          <form className="flex items-center gap-1.5 text-xs text-muted">
            {cat && <input type="hidden" name="cat" value={cat} />}
            <label htmlFor="on">{t.asOfWord}</label>
            <input id="on" type="date" name="on" defaultValue={asOf} className="min-h-9 rounded-lg border border-rule px-1.5" />
            <button className="min-h-9 rounded-lg border border-rule px-3 font-bold text-ink">{t.showWord}</button>
          </form>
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
        <p className="-mt-2 text-xs text-muted">
          {fx.fallback ? t.ratesFallback : t.ratesNote.replace("{date}", fx.date ?? "?")} {t.ratesKept}
        </p>

        <section>
          <h2 className="mb-1.5 text-[22px] font-semibold">{t.byCategory}</h2>
          <ul>
            {s.byCategory.map((c) => {
              const sf = sofar && !ONE_OFF.includes(c.category) && c.budget > 0 ? sofar.byCategory[c.category]! : null;
              const ahead = sf ? sf.spent > sf.planned : c.eur > c.budget;
              return (
                <li key={c.category} className="border-t border-hair">
                  <Link
                    href={cat === c.category ? "/expenses" : `/expenses?cat=${c.category}#list`}
                    aria-current={cat === c.category ? "true" : undefined}
                    className={`block py-2.5 ${cat === c.category ? "-mx-2 rounded-xl bg-mist px-2" : ""}`}
                  >
                    <span className="flex items-baseline justify-between gap-2 text-[15px]">
                      <span className="font-bold">{t[CAT_KEY[c.category]]}</span>
                      <span>
                        {eur(c.eur)} <span className="text-muted">/ {eur(c.budget)}</span>
                      </span>
                    </span>
                    <span className="relative mt-1.5 block h-2 rounded bg-rest-pale">
                      <span className="block h-full rounded" style={{ width: `${pct(c.eur, c.budget)}%`, background: ahead ? "#a3176b" : "#7a93b0" }} />
                      {sf && <span className="absolute -top-1 block h-4 w-0.5 bg-ink" style={{ left: `calc(${pct(sf.planned, c.budget)}% - 1px)` }} aria-hidden />}
                    </span>
                    {sf && (
                      <span className={`mt-1 block text-[13px] ${sf.spent > sf.planned ? "text-magenta-dark" : "text-muted"}`}>
                        {t.catSoFar.replace("{b}", eur(sf.planned))}
                        {sf.spent > sf.planned && `. ${t.overSoFar.replace("{x}", eur(sf.spent - sf.planned))}`}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        <section id="list" className="scroll-mt-3">
          <div className="flex items-baseline justify-between gap-2 pb-1">
            <h2 className="text-[22px] font-semibold">{cat ? t[CAT_KEY[cat]] : t.allExpenses}</h2>
            {cat && (
              <Link href="/expenses#list" className="text-sm font-bold">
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

        <details className="rounded-2xl border border-rule px-4">
          <summary className="flex min-h-12 cursor-pointer items-center font-bold">{t.changeBudget}</summary>
          <form action={saveBudgets} className="space-y-2 pb-4">
            <div className="grid grid-cols-2 gap-2">
              {CATEGORIES.map((c) => (
                <label key={c} className="text-sm">
                  <span className="block text-xs text-slate-600">{t[CAT_KEY[c]]} (€)</span>
                  <input name={c} inputMode="decimal" defaultValue={String(budgets[c] ?? 0)} className="min-h-11 w-full rounded-xl border border-rule px-3" />
                </label>
              ))}
            </div>
            <button className="min-h-12 w-full rounded-[14px] bg-ink font-bold text-white">{t.save}</button>
          </form>
        </details>

        <a href="/expenses/export" className="block text-center text-sm font-bold">
          {t.exportCsv}
        </a>
      </div>
      <Header t={t} locale={locale} active="expenses" />
    </main>
  );
}
