"use server";
import { revalidatePath, updateTag } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ROUTE_TAG, SETTINGS_COLUMNS, type FullSettings } from "@/lib/planData";

// Row level security enforces crew-only writes; these actions just pass values on.

export async function saveSettings(values: Partial<FullSettings>) {
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
  for (const [field, value] of Object.entries(values)) {
    const col = SETTINGS_COLUMNS[field as keyof FullSettings];
    if (col) row[col] = value;
  }
  const supabase = await createClient();
  const { error } = await supabase.from("voyage_settings").update(row).eq("id", 1);
  updateTag(ROUTE_TAG);
  revalidatePath("/plan");
  revalidatePath("/weather");
  return error ? { error: error.message } : { ok: true };
}

export async function setStayNights(waypointId: string, nights: number) {
  const supabase = await createClient();
  const { error } = await supabase.from("waypoints").update({ stay_nights: Math.max(0, Math.min(30, Math.round(nights))) }).eq("id", waypointId);
  updateTag(ROUTE_TAG);
  revalidatePath("/plan");
  return error ? { error: error.message } : { ok: true };
}

export async function makeActive(planId: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("route_plans").update({ is_active: false }).neq("id", planId);
  if (!error) await supabase.from("route_plans").update({ is_active: true }).eq("id", planId);
  updateTag(ROUTE_TAG);
  revalidatePath("/plan");
  revalidatePath("/");
}

const isDay = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Fixed dates (weddings, visits): the boat waits in harbour. Crew only (row level security). */
export async function addTripEvent(formData: FormData) {
  const title = String(formData.get("title") ?? "").trim().slice(0, 80);
  const starts = String(formData.get("starts") ?? "");
  const ends = String(formData.get("ends") ?? "") || starts;
  const kind = formData.get("kind") === "harbour" ? "harbour" : "away";
  const destination = String(formData.get("destination") ?? "").trim().slice(0, 80) || null;
  if (!title || !isDay(starts) || !isDay(ends) || ends < starts) return;
  const supabase = await createClient();
  await supabase.from("trip_events").insert({ title, starts, ends, kind, destination });
  revalidatePath("/plan");
}

export async function deleteTripEvent(formData: FormData) {
  const supabase = await createClient();
  await supabase.from("trip_events").delete().eq("id", String(formData.get("id") ?? ""));
  revalidatePath("/plan");
}

/** Backup harbours: the crew hides one that does not suit us, and can bring them all back. */
export async function hideFallback(formData: FormData) {
  const supabase = await createClient();
  await supabase.from("fallback_harbours").update({ status: "hidden" }).eq("id", String(formData.get("id") ?? ""));
  revalidatePath("/plan");
  revalidatePath("/weather/plan");
}

export async function showHiddenFallbacks() {
  const supabase = await createClient();
  await supabase.from("fallback_harbours").update({ status: "proposed" }).eq("status", "hidden");
  revalidatePath("/plan");
  revalidatePath("/weather/plan");
}
