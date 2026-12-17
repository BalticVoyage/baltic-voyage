import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient, currentUserId } from "@/lib/supabase/server";

/** Whether the signed-in user is crew (once per request). */
export const isCrewUser = cache(async (): Promise<boolean> => {
  const id = await currentUserId();
  if (!id) return false;
  const db = await createClient();
  const { data } = await db.from("profiles").select("role").eq("id", id).maybeSingle();
  return data?.role === "crew";
});

/** Weather and route planning are for the crew only; family and friends go to the map. */
export async function requireCrew() {
  if (!(await isCrewUser())) redirect("/");
}
