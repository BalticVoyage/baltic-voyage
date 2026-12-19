import { createClient } from "@/lib/supabase/server";
import { getMessages } from "@/lib/i18n";
import { buildNearby } from "@/lib/nearbyData";
import { Nearby, type NearbyLabels } from "./Nearby";

/** "Where can we go?": the harbours within reach right now, quickest first. Works offline from the phone's saved copy. */
export default async function NearbyPage() {
  const { locale, t } = await getMessages();
  const db = await createClient();
  const data = await buildNearby(db);
  const L = Object.fromEntries(Object.entries(t).filter(([k]) => /^(nb|td|r[A-Z])/.test(k))) as NearbyLabels;
  return <Nearby data={data} L={L} locale={locale} />;
}
