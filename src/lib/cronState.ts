import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export async function getState<T>(db: SupabaseClient, key: string): Promise<T | null> {
  const { data } = await db.from("app_state").select("value").eq("key", key).maybeSingle();
  return (data?.value as T) ?? null;
}
export async function setState(db: SupabaseClient, key: string, value: unknown) {
  await db.from("app_state").upsert({ key, value, updated_at: new Date().toISOString() });
}
