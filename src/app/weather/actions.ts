"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadWeather } from "@/lib/weatherData";
import { buildThreeDays, legsOfPath, type PathPick } from "@/lib/threeDays";
import { nowS } from "@/lib/today";
import { getLocale, getMessages, messagesFor } from "@/lib/i18n";
import { sendPush, type PushSub } from "@/lib/push";

async function me() {
  const db = await createClient();
  const { data } = await db.auth.getUser();
  const userId = data.user?.id;
  if (!userId) throw new Error("not logged in");
  return { db, userId };
}

/**
 * Save the next 3 days as chosen (there is no save button: every choice counts at once). The plan is
 * built again here from the forecast and only choices and departures it offers are accepted.
 */
export async function saveDays(path: PathPick[]): Promise<{ ok: true } | { error: string }> {
  const { db, userId } = await me();
  const ctx = await loadWeather(db, { userId });
  if (!ctx || !ctx.isCrew) return { error: "crew only" };
  const { locale, t } = await getMessages();
  const d = buildThreeDays(ctx, t, locale, nowS());
  const legs = d && legsOfPath(d, path);
  if (!d || !legs) return { error: "plan changed" };
  const at = new Date().toISOString();
  const rows = legs.map((l) => {
    const st = ctx.stages[l.stage];
    const off = ctx.windows.get(l.stage)?.fromOffset ?? 0;
    return {
      plan_id: ctx.plan.id,
      from_wp: st.from.id,
      to_wp: st.to.id,
      day: new Date((l.dep + off) * 1000).toISOString().slice(0, 10),
      departure: new Date(l.dep * 1000).toISOString(),
      arrival: new Date(l.arr * 1000).toISOString(),
      verdict: l.verdict,
      wind_kn: l.wind,
      gust_kn: l.gust,
      option: "steady",
      stop_id: l.stop ?? null,
      part: l.part ?? null,
      saved_by: userId,
      saved_at: at,
    };
  });
  // Replace the plan for the stages ahead; days already sailed stay as they were.
  const aheadFrom = ctx.ahead.map((s) => s.from.id);
  if (aheadFrom.length) {
    const { error } = await db.from("stage_plans").delete().eq("plan_id", ctx.plan.id).in("from_wp", aheadFrom);
    if (error) return { error: error.message };
  }
  if (rows.length) {
    const { error } = await db.from("stage_plans").insert(rows);
    if (error) return { error: error.message };
  }
  await resetAlertBaseline();
  revalidatePath("/");
  return { ok: true };
}

/** After saving, alerts compare against the new plan. */
async function resetAlertBaseline() {
  await createAdminClient().from("app_state").delete().eq("key", "alert_baseline");
}

// --- Phone alerts -------------------------------------------------------------------------

type SubJson = { endpoint: string; keys: { p256dh: string; auth: string } };
export type Prefs = { verdict: boolean; wind: boolean; morning?: boolean };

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
