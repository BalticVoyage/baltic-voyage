import { createClient } from "@/lib/supabase/server";
import { isCrewUser } from "@/lib/crew";
import { toCsv, type Expense } from "@/lib/expenses";

/** All expenses as a CSV file (for a spreadsheet). Crew only. */
export async function GET() {
  if (!(await isCrewUser())) return new Response("crew only", { status: 403 });
  const db = await createClient();
  const { data } = await db.from("expenses").select("id, day, amount, currency, rate, eur, category, note, place").order("day").order("created_at");
  const list = (data ?? []).map((r) => ({ ...r, amount: Number(r.amount), rate: Number(r.rate), eur: Number(r.eur) })) as Expense[];
  return new Response("﻿" + toCsv(list), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="baltic-voyage-expenses.csv"' },
  });
}
