import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMessages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { CopyField } from "@/components/CopyField";

// Crew-only: values to paste into the Overland app on each crew iPhone.
export default async function SetupPage() {
  const { locale, t } = await getMessages();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role, display_name").eq("id", auth.user?.id ?? "").maybeSingle();
  if (me?.role !== "crew") redirect("/");

  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const device = `${(me.display_name ?? "crew").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-iphone`;
  const token = process.env.OVERLAND_TOKEN ?? "";

  const steps: Record<typeof locale, string[]> = {
    de: [
      "Overland GPS Tracker aus dem App Store installieren und öffnen. Standortzugriff „Immer“ erlauben.",
      "In Overland die Einstellungen öffnen und den Empfänger (Receiver Endpoint) einrichten: unten stehende Adresse und den Token einfügen.",
      "Empfohlen fürs Segeln: Genauigkeit „Best“, Aktivitätstyp „Other Navigation“, „Pause automatisch“ aus, nur signifikante Änderungen aus, Sende-Intervall 5 Minuten.",
      "Tracking starten. Nach ein paar Minuten erscheint die Position auf der Karte.",
    ],
    fr: [
      "Installer Overland GPS Tracker depuis l'App Store et l'ouvrir. Autoriser la localisation « Toujours ».",
      "Dans les réglages d'Overland, configurer le récepteur (Receiver Endpoint) : coller l'adresse et le jeton ci-dessous.",
      "Recommandé pour la voile : précision « Best », type d'activité « Other Navigation », pause automatique désactivée, changements significatifs uniquement désactivé, envoi toutes les 5 minutes.",
      "Démarrer le suivi. La position apparaît sur la carte après quelques minutes.",
    ],
    en: [
      "Install Overland GPS Tracker from the App Store and open it. Allow location access “Always”.",
      "In Overland's settings, set up the receiver endpoint: paste the address and token below.",
      "Recommended for sailing: accuracy “Best”, activity type “Other Navigation”, automatic pause off, significant changes only off, send interval 5 minutes.",
      "Start tracking. After a few minutes the position appears on the map.",
    ],
  };

  return (
    <main className="with-tabs flex min-h-dvh flex-col">
      <Header t={t} locale={locale} active="map" />
      <div className="mx-auto w-full max-w-2xl space-y-4 p-4">
        <h1 className="text-xl font-semibold text-sky-950">Overland</h1>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700">
          {steps[locale].map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <CopyField label="Receiver Endpoint URL" value={`${origin}/api/overland?device=${device}`} />
        <CopyField label="Access Token" value={token} secret />
        <CopyField label="Device ID" value={device} />
      </div>
    </main>
  );
}
