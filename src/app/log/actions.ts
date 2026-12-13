"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildLogDay } from "@/lib/logbook";
import { isCrewUser } from "@/lib/crew";
import { dayStart, tzFor } from "@/lib/tz";

const KINDS = ["sail", "harbour", "ashore", "mixed"];
const EVENTS = ["engine_on", "engine_off", "sails_up", "sails_down", "reef", "sighting", "crew", "note"];
const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);

async function crew() {
  if (!(await isCrewUser())) throw new Error("crew only");
  const db = await createClient();
  const { data } = await db.auth.getUser();
  return { db, userId: data.user!.id };
}

function done(day: string) {
  revalidatePath(`/log/${day}`);
  revalidatePath("/log");
  revalidatePath("/journal");
}

/** Correct what kind of day it was (sailing, harbour, ashore, mixed). */
export async function setKind(formData: FormData) {
  const day = String(formData.get("day"));
  const kind = String(formData.get("kind"));
  if (!isDay(day) || !KINDS.includes(kind)) throw new Error("bad input");
  const { db, userId } = await crew();
  const { data: row } = await db.from("log_days").select("kind_auto").eq("day", day).single();
  // Back to what was detected: no longer a correction.
  const { error } = await db.from("log_days").update({ kind, kind_set_by: row?.kind_auto === kind ? null : userId }).eq("day", day);
  if (error) throw new Error(error.message);
  done(day);
}

/** One tap in the quick log: engine, sails, reef, sighting, crew, note. Time = now (or the given time), position = the boat's last. */
export async function addEvent(formData: FormData) {
  const day = String(formData.get("day"));
  const kind = String(formData.get("kind"));
  const body = String(formData.get("body") ?? "").trim().slice(0, 2000);
  const time = String(formData.get("time") ?? "");
  const crewOnly = formData.get("crewOnly") === "on";
  if (!isDay(day) || !EVENTS.includes(kind)) throw new Error("bad input");
  if ((kind === "note" || kind === "sighting" || kind === "crew") && !body && formData.has("body")) return;
  const { db, userId } = await crew();
  const { data: pos } = await db.rpc("latest_position");
  const p = pos?.[0];
  let at = new Date();
  if (/^\d{2}:\d{2}$/.test(time)) {
    const tz = p ? tzFor(p.lat, p.lon) : "Europe/Copenhagen";
    at = new Date((dayStart(day, tz) + Number(time.slice(0, 2)) * 3600 + Number(time.slice(3)) * 60) * 1000);
  }
  const { error } = await db.from("log_events").insert({ day, at: at.toISOString(), kind, body, lat: p?.lat ?? null, lon: p?.lon ?? null, visibility: crewOnly ? "crew" : "all", author_id: userId });
  if (error) throw new Error(error.message);
  done(day);
}

export async function deleteEvent(formData: FormData) {
  const id = String(formData.get("id"));
  const day = String(formData.get("day"));
  const { db } = await crew();
  await db.from("log_events").delete().eq("id", id);
  done(day);
}

/** Build the day again from the track now (also done every hour). */
export async function rebuildDay(formData: FormData) {
  const day = String(formData.get("day"));
  if (!isDay(day)) throw new Error("bad input");
  await crew();
  await buildLogDay(createAdminClient(), day);
  done(day);
}
