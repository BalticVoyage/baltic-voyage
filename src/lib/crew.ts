import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/** Whether the signed-in user is crew (once per request). */
export const isCrewUser = cache(async (): Promise<boolean> => {
  const db = await createClient();
  const { data: auth } = await db.auth.getUser();
  if (!auth.user) return false;
  const { data } = await db.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
  return data?.role === "crew";
});

/** Weather and route planning are for the crew only; family and friends go to the map. */
export async function requireCrew() {
  if (!(await isCrewUser())) redirect("/");
}
