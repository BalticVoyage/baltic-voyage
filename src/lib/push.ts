import "server-only";
import webpush from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getState } from "./cronState";

export type PushSub = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string; prefs: { verdict?: boolean; wind?: boolean; morning?: boolean }; locale: string };
export type PushMessage = { title: string; body: string; url: string; tag?: string };

type Vapid = { publicKey: string; privateKey: string };

/** The public half of the push key (safe to give to the browser). */
export async function vapidPublicKey(db: SupabaseClient): Promise<string | null> {
  return (await getState<Vapid>(db, "vapid"))?.publicKey ?? null;
}

/** Sends to each subscription; forgets phones the push service says are gone. Returns how many were sent. */
export async function sendPush(db: SupabaseClient, subs: PushSub[], msg: (s: PushSub) => PushMessage | null): Promise<number> {
  const keys = await getState<Vapid>(db, "vapid");
  if (!keys || subs.length === 0) return 0;
  // The push services want an https: contact URL for the sender.
  const site = process.env.SITE_URL ?? "";
  const subject = site.startsWith("https://") ? site : "https://baltic-voyage.netlify.app";
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      const m = msg(s);
      if (!m) return;
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(m), {
          vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
          TTL: 6 * 3600,
          urgency: "normal",
        });
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("id", s.id);
        else console.error("push failed", code, (e as Error).message);
      }
    }),
  );
  return sent;
}
