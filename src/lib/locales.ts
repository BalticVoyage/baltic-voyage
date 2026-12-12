export const locales = ["de", "fr", "en"] as const;
export type Locale = (typeof locales)[number];
