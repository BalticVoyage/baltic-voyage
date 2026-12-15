"use client";
import { useState, useTransition } from "react";
import { saveSettings } from "@/app/plan/actions";
import type { FullSettings } from "@/lib/planData";
import type { Locale } from "@/lib/locales";

type Field = { key: keyof FullSettings; type: "date" | "time" | "number" | "checkbox"; step?: number; unit?: string; label: Record<Locale, string> };

const GROUPS: { title: Record<Locale, string>; fields: Field[] }[] = [
  {
    title: { de: "Reise", fr: "Voyage", en: "Trip" },
    fields: [
      { key: "startDate", type: "date", label: { de: "Abfahrt", fr: "Départ", en: "Departure" } },
      { key: "endDate", type: "date", label: { de: "Zurück", fr: "Retour", en: "Back home" } },
      { key: "harbourDaysPerWeek", type: "number", step: 0.5, unit: "/7", label: { de: "Hafentage pro Woche", fr: "Jours au port par semaine", en: "Harbour days per week" } },
      { key: "maxDaysInARow", type: "number", step: 1, label: { de: "Max. Segeltage am Stück", fr: "Max. jours de navigation d'affilée", en: "Max. sailing days in a row" } },
    ],
  },
  {
    title: { de: "Segeltag (mit Baby)", fr: "Journée de navigation (avec bébé)", en: "Sailing day (with baby)" },
    fields: [
      { key: "maxHoursPerDay", type: "number", step: 0.5, unit: "h", label: { de: "Normaler Segeltag", fr: "Journée normale", en: "Normal sailing day" } },
      { key: "hardMaxHoursPerDay", type: "number", step: 0.5, unit: "h", label: { de: "Absolutes Maximum", fr: "Maximum absolu", en: "Hard maximum" } },
      { key: "maxStageNm", type: "number", step: 1, unit: "nm", label: { de: "Max. Etappe", fr: "Étape max.", en: "Max. stage" } },
      { key: "preferredDeparture", type: "time", label: { de: "Bevorzugte Abfahrt", fr: "Départ préféré", en: "Preferred departure" } },
      { key: "arriveBeforeSunsetH", type: "number", step: 0.5, unit: "h", label: { de: "Ankunft vor Sonnenuntergang", fr: "Arrivée avant le coucher du soleil", en: "Arrive before sunset" } },
      { key: "nightSailing", type: "checkbox", label: { de: "Nachtfahrten erlaubt", fr: "Navigation de nuit autorisée", en: "Night sailing allowed" } },
    ],
  },
  {
    title: { de: "Wettergrenzen", fr: "Limites météo", en: "Weather limits" },
    fields: [
      { key: "maxWindKn", type: "number", step: 1, unit: "kn", label: { de: "Max. Wind (Mittel)", fr: "Vent max. (moyen)", en: "Max. wind (mean)" } },
      { key: "maxGustKn", type: "number", step: 1, unit: "kn", label: { de: "Max. Böen", fr: "Rafales max.", en: "Max. gusts" } },
      { key: "maxWaveM", type: "number", step: 0.1, unit: "m", label: { de: "Max. Welle", fr: "Vague max.", en: "Max. waves" } },
      { key: "maxUpwindWindKn", type: "number", step: 1, unit: "kn", label: { de: "Max. Wind beim Kreuzen", fr: "Vent max. au près", en: "Max. wind when beating" } },
      { key: "motorBelowKn", type: "number", step: 0.5, unit: "kn", label: { de: "Motoren unter", fr: "Moteur en dessous de", en: "Motor below" } },
      { key: "weatherReachDays", type: "number", step: 1, unit: "×", label: { de: "Wetter für Tagesetappen ums Boot (1–10)", fr: "Météo pour étapes autour du bateau (1–10)", en: "Weather for day trips around the boat (1–10)" } },
    ],
  },
  {
    title: { de: "Boot & Planung", fr: "Bateau et planification", en: "Boat & planning" },
    fields: [
      { key: "sailSpeedKn", type: "number", step: 0.1, unit: "kn", label: { de: "Ø Fahrt unter Segel", fr: "Vitesse moy. à la voile", en: "Avg. speed under sail" } },
      { key: "motorSpeedKn", type: "number", step: 0.1, unit: "kn", label: { de: "Fahrt unter Motor", fr: "Vitesse au moteur", en: "Speed under motor" } },
      { key: "canalSpeedKn", type: "number", step: 0.1, unit: "kn", label: { de: "Ø Kanal inkl. Schleusen", fr: "Moy. canal écluses comprises", en: "Avg. canal incl. locks" } },
      { key: "polarFactor", type: "number", step: 0.05, unit: "×", label: { de: "Polaren-Faktor (beladen)", fr: "Facteur polaire (chargé)", en: "Polar factor (loaded)" } },
      { key: "routeFactor", type: "number", step: 0.05, unit: "×", label: { de: "Umwegfaktor", fr: "Facteur de détour", en: "Route factor" } },
      { key: "draftM", type: "number", step: 0.05, unit: "m", label: { de: "Tiefgang", fr: "Tirant d'eau", en: "Draft" } },
      { key: "airDraftM", type: "number", step: 0.5, unit: "m", label: { de: "Masthöhe über Wasser", fr: "Tirant d'air", en: "Air draft" } },
    ],
  },
];

export function SettingsForm({ settings, locale, labels }: { settings: FullSettings; locale: Locale; labels: { title: string; save: string; saved: string } }) {
  const [values, setValues] = useState<FullSettings>(settings);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const set = (k: keyof FullSettings, v: unknown) => setValues({ ...values, [k]: v });

  return (
    <details className="rounded-2xl bg-white p-3 border border-rule">
      <summary className="cursor-pointer font-semibold text-sky-950">⚙️ {labels.title}</summary>
      <form
        className="mt-3 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const res = await saveSettings(values);
            setMsg(res.error ?? labels.saved);
          });
        }}
      >
        {GROUPS.map((g) => (
          <fieldset key={g.title.en}>
            <legend className="mb-1 text-sm font-medium text-slate-700">{g.title[locale]}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {g.fields.map((f) => (
                <label key={f.key} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2 py-1.5 text-sm">
                  <span className="text-slate-700">{f.label[locale]}</span>
                  {f.type === "checkbox" ? (
                    <input type="checkbox" checked={Boolean(values[f.key])} onChange={(e) => set(f.key, e.target.checked)} />
                  ) : (
                    <span className="flex items-center gap-1">
                      <input
                        type={f.type}
                        step={f.step}
                        value={String(values[f.key] ?? "")}
                        onChange={(e) => set(f.key, f.type === "number" ? Number(e.target.value) : e.target.value)}
                        className="w-28 rounded border border-slate-300 px-1.5 py-0.5 text-right"
                      />
                      {f.unit && <span className="w-6 text-xs text-slate-500">{f.unit}</span>}
                    </span>
                  )}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <div className="flex items-center gap-3">
          <button disabled={pending} className="min-h-12 rounded-[14px] bg-magenta px-5 font-bold text-white disabled:opacity-50">
            {labels.save}
          </button>
          {msg && <span className="text-sm text-slate-600">{msg}</span>}
        </div>
      </form>
    </details>
  );
}
