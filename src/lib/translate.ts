import "server-only";
import { locales, type Locale } from "./locales";

// Automatic translation with the DeepL API (free tier: 500,000 characters/month).
// Without DEEPL_API_KEY nothing is translated and readers see the original.

const TARGET: Record<Locale, string> = { de: "DE", fr: "FR", en: "EN-GB" };

export type TranslationResult = { sourceLang: string | null; translations: Partial<Record<Locale, string>> };

export async function translateToAll(text: string): Promise<TranslationResult> {
  const key = process.env.DEEPL_API_KEY;
  if (!key || !text.trim()) return { sourceLang: null, translations: {} };
  const endpoint = key.endsWith(":fx") ? "https://api-free.deepl.com/v2/translate" : "https://api.deepl.com/v2/translate";

  let sourceLang: string | null = null;
  const translations: Partial<Record<Locale, string>> = {};
  for (const locale of locales) {
    if (sourceLang === locale) continue;
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: `DeepL-Auth-Key ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ text: [text], target_lang: TARGET[locale] }),
      });
      if (!res.ok) {
        console.error("DeepL error", res.status, await res.text());
        continue;
      }
      const data = (await res.json()) as { translations: { detected_source_language: string; text: string }[] };
      const t = data.translations[0];
      sourceLang = t.detected_source_language.slice(0, 2).toLowerCase();
      if (sourceLang !== locale) translations[locale] = t.text;
    } catch (e) {
      console.error("DeepL request failed", e);
    }
  }
  if (sourceLang && sourceLang in translations) delete translations[sourceLang as Locale];
  return { sourceLang, translations };
}
