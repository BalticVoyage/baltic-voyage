"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isCrewUser } from "@/lib/crew";
import { CATEGORIES, parseAmount, type Category } from "@/lib/expenses";
import { CURRENCIES, ratesPerEuro, type Currency } from "@/lib/fx";

async function crew() {
  if (!(await isCrewUser())) throw new Error("crew only");
  const db = await createClient();
  const { data } = await db.auth.getUser();
  return { db, userId: data.user!.id };
}

export type AddResult = { ok?: true; error?: string };

/** Add an expense; the euro amount uses today's ECB rate (kept with the expense, so totals never shift). */
export async function addExpense(_prev: AddResult | null, formData: FormData): Promise<AddResult> {
  const amount = parseAmount(String(formData.get("amount") ?? ""));
  const currency = String(formData.get("currency")) as Currency;
  const category = String(formData.get("category")) as Category;
  const day = String(formData.get("day"));
  if (amount == null) return { error: "amount" };
  if (!CURRENCIES.includes(currency) || !CATEGORIES.includes(category) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { error: "input" };
  const { db, userId } = await crew();
  const { rates } = await ratesPerEuro();
  const rate = rates[currency];
  const { error } = await db.from("expenses").insert({
    day,
    amount,
    currency,
    rate,
    eur: Math.round((amount / rate) * 100) / 100,
    category,
    note: String(formData.get("note") ?? "").trim().slice(0, 500),
    place: String(formData.get("place") ?? "").trim().slice(0, 120) || null,
    author_id: userId,
  });
  if (error) return { error: error.message };
  revalidatePath("/expenses");
  return { ok: true };
}

export async function deleteExpense(formData: FormData) {
  const { db } = await crew();
  await db.from("expenses").delete().eq("id", String(formData.get("id")));
  revalidatePath("/expenses");
}

export async function saveBudgets(formData: FormData) {
  const { db } = await crew();
  const rows = CATEGORIES.map((category) => ({ category, eur: parseAmount(String(formData.get(category) ?? "")) ?? 0 }));
  const { error } = await db.from("expense_budgets").upsert(rows);
  if (error) throw new Error(error.message);
  revalidatePath("/expenses");
}
