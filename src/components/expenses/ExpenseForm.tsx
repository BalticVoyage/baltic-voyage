"use client";
import { useActionState, useEffect, useRef } from "react";
import { addExpense, type AddResult } from "@/app/expenses/actions";

type Labels = { title: string; amount: string; currency: string; category: string; day: string; place: string; note: string; notePlaceholder: string; add: string; saved: string; badAmount: string; error: string };

/** Quick entry: amount, currency, a big category button, done. Date, place and note are optional. */
export function ExpenseForm({ categories, currencies, defaultCurrency, today, place, labels }: { categories: { id: string; label: string }[]; currencies: readonly string[]; defaultCurrency: string; today: string; place: string; labels: Labels }) {
  const [state, action, pending] = useActionState<AddResult | null, FormData>(addExpense, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) {
      const f = form.current;
      if (!f) return;
      (f.elements.namedItem("amount") as HTMLInputElement).value = "";
      (f.elements.namedItem("note") as HTMLInputElement).value = "";
    }
  }, [state]);
  return (
    <form ref={form} action={action} className="space-y-3 rounded-xl bg-white p-4 shadow-sm">
      <h2 className="font-semibold text-slate-900">{labels.title}</h2>
      <div className="flex gap-2">
        <label className="flex-1">
          <span className="block text-xs text-slate-600">{labels.amount}</span>
          <input name="amount" inputMode="decimal" autoComplete="off" required className="min-h-12 w-full rounded-lg border border-slate-300 px-3 text-xl font-semibold" placeholder="0,00" />
        </label>
        <label className="w-28">
          <span className="block text-xs text-slate-600">{labels.currency}</span>
          <select name="currency" defaultValue={defaultCurrency} className="min-h-12 w-full rounded-lg border border-slate-300 bg-white px-2 font-semibold">
            {currencies.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      <fieldset>
        <legend className="text-xs text-slate-600">{labels.category}</legend>
        <div className="mt-1 grid grid-cols-3 gap-1.5">
          {categories.map((c, i) => (
            <label key={c.id} className="flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-slate-300 px-1 text-center text-sm leading-tight font-semibold text-slate-800 has-checked:border-sky-900 has-checked:bg-sky-900 has-checked:text-white">
              <input type="radio" name="category" value={c.id} defaultChecked={i === 0} className="sr-only" />
              {c.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex gap-2">
        <label className="w-40">
          <span className="block text-xs text-slate-600">{labels.day}</span>
          <input type="date" name="day" defaultValue={today} required className="min-h-11 w-full rounded-lg border border-slate-300 px-2" />
        </label>
        <label className="flex-1">
          <span className="block text-xs text-slate-600">{labels.place}</span>
          <input name="place" defaultValue={place} maxLength={120} className="min-h-11 w-full rounded-lg border border-slate-300 px-2" />
        </label>
      </div>
      <label className="block">
        <span className="block text-xs text-slate-600">{labels.note}</span>
        <input name="note" maxLength={500} placeholder={labels.notePlaceholder} className="min-h-11 w-full rounded-lg border border-slate-300 px-2" />
      </label>
      <button disabled={pending} className="min-h-12 w-full rounded-lg bg-sky-900 font-semibold text-white disabled:opacity-60">
        {labels.add}
      </button>
      <p role="status" className="min-h-5 text-sm">
        {state?.ok && <span className="text-green-800">✓ {labels.saved}</span>}
        {state?.error && <span className="text-red-700">{state.error === "amount" ? labels.badAmount : `${labels.error}: ${state.error}`}</span>}
      </p>
    </form>
  );
}
