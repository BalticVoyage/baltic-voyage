"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadWeather } from "@/lib/weatherData";
import { parseFixes, planDays, rechain, PLAN_OPTIONS, type PlanOption } from "@/lib/planner";
import type { Run } from "@/lib/weather";
import { getLocale, messagesFor } from "@/lib/i18n";
import { sendPush, type PushSub } from "@/lib/push";

const row = (planId: string, st: { from: { id: string }; to: { id: string } }, date: string, r: Run | undefined, option: string, userId: string) => ({
  plan_id: planId,
  from_wp: st.from.id,
  to_wp: st.to.id,
  day: date,
  departure: r ? new Date(r.departure * 1000).toISOString() : null,
  arrival: r ? new Date(r.arrival * 1000).toISOString() : null,
  verdict: r?.verdict ?? null,
  wind_kn: r ? Math.round(r.maxWind) : null,
  gust_kn: r ? Math.round(r.maxGust) : null,
  option,
  saved_by: userId,
  saved_at: new Date().toISOString(),
});

async function me() {
  const db = await createClient();
  const { data } = await db.auth.getUser();
  const userId = data.user?.id;
  if (!userId) throw new Error("not logged in");
  return { db, userId };
}

/** Save the chosen option as our plan (computed again here, never taken from the browser). */
export async function savePlan(formData: FormData) {
  const opt = String(formData.get("opt")) as PlanOption;
  if (!PLAN_OPTIONS.includes(opt)) throw new Error("bad option");
  const { db, userId } = await me();
  const ctx = await loadWeather(db, { userId });
  if (!ctx || !ctx.isCrew) throw new Error("crew only");
  const days = planDays(ctx.ahead, ctx.windows, ctx.dates, opt, ctx.settings, parseFixes(String(formData.get("fix") ?? "")));
  const rows = days.flatMap((d) => d.legs.map((l) => row(ctx.plan.id, l.stage, d.date, l.run, opt, userId)));
  // Replace the plan for the stages ahead; days already sailed stay as they were.
  const aheadFrom = ctx.ahead.map((s) => s.from.id);
  if (aheadFrom.length) await db.from("stage_plans").delete().eq("plan_id", ctx.plan.id).in("from_wp", aheadFrom);
  if (rows.length) {
    const { error } = await db.from("stage_plans").insert(rows);
    if (error) throw new Error(error.message);
  }
  await resetAlertBaseline();
  revalidatePath("/weather", "layout");
  redirect("/weather/plan");
}

/** Sail one stage on another day; the stages after it move along to the next good days. */
export async function moveStage(formData: FormData) {
  const index = Number(formData.get("stage"));
  const date = String(formData.get("date"));
  const dep = Number(formData.get("dep")) || null;
  const { db, userId } = await me();
  const ctx = await loadWeather(db, { userId });
  if (!ctx || !ctx.isCrew) throw new Error("crew only");
  const order = ctx.ahead.map((s) => s.index);
  if (!order.includes(index) || !ctx.dates.includes(date)) throw new Error("stage or day out of reach");
  const savedDays = new Map([...ctx.saved.entries()].filter(([k]) => order.includes(k)).map(([k, v]) => [k, v.day]));
  const best = (k: number, d: string) => {
    const day = ctx.windows.get(k)?.days.find((x) => x.day.date === d);
    // The departure chosen by hand for the moved stage; the best of the day for the others.
    return (k === index && dep ? day?.runs.find((r) => r.departure === dep) : undefined) ?? day?.best;
  };
  // Stages that keep their day also keep their saved departure.
  const keep = (k: number, d: string) => {
    const sv = ctx.saved.get(k);
    if (k === index || sv?.day !== d || !sv.departure) return undefined;
    const t = Date.parse(sv.departure) / 1000;
    return ctx.windows.get(k)?.days.find((x) => x.day.date === d)?.runs.find((r) => r.departure === t);
  };
  const next = rechain(order, savedDays, index, date, ctx.dates, (k, d) => best(k, d)?.verdict === "go");
  const option = ctx.saved.values().next().value?.option ?? "steady";
  const rows = [...next.entries()].map(([k, d]) => row(ctx.plan.id, ctx.stages[k], d, keep(k, d) ?? best(k, d), option, userId));
  const { error } = await db.from("stage_plans").upsert(rows);
  if (error) throw new Error(error.message);
  const dropped = order.filter((k) => !next.has(k) && ctx.saved.has(k)).map((k) => ctx.stages[k].from.id);
  if (dropped.length) await db.from("stage_plans").delete().eq("plan_id", ctx.plan.id).in("from_wp", dropped);
  await resetAlertBaseline();
  revalidatePath("/weather");
  redirect(`/weather/day?stage=${index + 1}&date=${date}`);
}

/** After saving, alerts compare against the new plan. */
async function resetAlertBaseline() {
  await createAdminClient().from("app_state").delete().eq("key", "alert_baseline");
}

// --- Phone alerts -------------------------------------------------------------------------

type SubJson = { endpoint: string; keys: { p256dh: string; auth: string } };
export type Prefs = { verdict: boolean; wind: boolean; morning: boolean };

export async function subscribePush(sub: SubJson, prefs: Prefs) {
  const { db, userId } = await me();
  const locale = await getLocale();
  const { error } = await db
    .from("push_subscriptions")
    .upsert({ user_id: userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, prefs, locale }, { onConflict: "endpoint" });
  return error ? { error: error.message } : { ok: true };
}

export async function updatePushPrefs(endpoint: string, prefs: Prefs) {
  const { db } = await me();
  const { error } = await db.from("push_subscriptions").update({ prefs, locale: await getLocale() }).eq("endpoint", endpoint);
  return error ? { error: error.message } : { ok: true };
}

export async function unsubscribePush(endpoint: string) {
  const { db } = await me();
  await db.from("push_subscriptions").delete().eq("endpoint", endpoint);
  return { ok: true };
}

export async function getPushPrefs(endpoint: string): Promise<Prefs | null> {
  const { db } = await me();
  const { data } = await db.from("push_subscriptions").select("prefs").eq("endpoint", endpoint).maybeSingle();
  return (data?.prefs as Prefs) ?? null;
}

export async function testPush(endpoint: string) {
  const { db } = await me();
  const { data } = await db.from("push_subscriptions").select("*").eq("endpoint", endpoint).maybeSingle();
  if (!data) return { error: "not subscribed" };
  const t = messagesFor(await getLocale());
  const sent = await sendPush(createAdminClient(), [data as PushSub], () => ({ title: t.testTitle, body: t.testBody, url: "/weather" }));
  return sent ? { ok: true } : { error: "push failed" };
}
