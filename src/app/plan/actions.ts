"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { SETTINGS_COLUMNS, type FullSettings } from "@/lib/planData";

// Row level security enforces crew-only writes; these actions just pass values on.

export async function saveSettings(values: Partial<FullSettings>) {
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
  for (const [field, value] of Object.entries(values)) {
    const col = SETTINGS_COLUMNS[field as keyof FullSettings];
    if (col) row[col] = value;
  }
  const supabase = await createClient();
  const { error } = await supabase.from("voyage_settings").update(row).eq("id", 1);
  revalidatePath("/plan");
  revalidatePath("/weather");
  return error ? { error: error.message } : { ok: true };
}

export async function setStayNights(waypointId: string, nights: number) {
  const supabase = await createClient();
  const { error } = await supabase.from("waypoints").update({ stay_nights: Math.max(0, Math.min(30, Math.round(nights))) }).eq("id", waypointId);
  revalidatePath("/plan");
  return error ? { error: error.message } : { ok: true };
}

export async function makeActive(planId: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("route_plans").update({ is_active: false }).neq("id", planId);
  if (!error) await supabase.from("route_plans").update({ is_active: true }).eq("id", planId);
  revalidatePath("/plan");
  revalidatePath("/");
}
