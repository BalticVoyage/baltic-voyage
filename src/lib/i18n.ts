// Minimal translations. Add keys here in all three languages.
import { cookies, headers } from "next/headers";

import { locales, type Locale } from "./locales";
export { locales, type Locale };

const dict = {
  en: {
    appName: "Baltic Voyage",
    loginTitle: "Follow our Baltic voyage",
    loginIntro: "This journal is private. Enter the email address you were invited with and we will send you a login link.",
    email: "Email address",
    sendLink: "Send login link",
    linkSent: "Check your inbox: we sent you a login link.",
    loginFailed: "That did not work. Is this the address you were invited with?",
    logout: "Log out",
    lastPosition: "Last position",
    speed: "Speed",
    noTrackYet: "No track yet: the voyage starts in June.",
    updated: "updated",
  },
  de: {
    appName: "Ostsee-Reise",
    loginTitle: "Folgt unserer Ostsee-Reise",
    loginIntro: "Dieses Logbuch ist privat. Gib die E-Mail-Adresse ein, mit der du eingeladen wurdest, dann schicken wir dir einen Login-Link.",
    email: "E-Mail-Adresse",
    sendLink: "Login-Link senden",
    linkSent: "Schau in dein Postfach: Wir haben dir einen Login-Link geschickt.",
    loginFailed: "Das hat nicht geklappt. Ist das die Adresse, mit der du eingeladen wurdest?",
    logout: "Abmelden",
    lastPosition: "Letzte Position",
    speed: "Geschwindigkeit",
    noTrackYet: "Noch kein Track: Die Reise beginnt im Juni.",
    updated: "aktualisiert",
  },
  fr: {
    appName: "Voyage en Baltique",
    loginTitle: "Suivez notre voyage en Baltique",
    loginIntro: "Ce journal est privé. Saisissez l'adresse e-mail avec laquelle vous avez été invité·e et nous vous enverrons un lien de connexion.",
    email: "Adresse e-mail",
    sendLink: "Envoyer le lien de connexion",
    linkSent: "Consultez votre boîte mail : nous vous avons envoyé un lien de connexion.",
    loginFailed: "Cela n'a pas fonctionné. Est-ce bien l'adresse de votre invitation ?",
    logout: "Se déconnecter",
    lastPosition: "Dernière position",
    speed: "Vitesse",
    noTrackYet: "Pas encore de trace : le voyage commence en juin.",
    updated: "mis à jour",
  },
} satisfies Record<Locale, Record<string, string>>;

export type Messages = (typeof dict)["en"];

function pick(value: string | undefined | null): Locale | null {
  const v = value?.slice(0, 2).toLowerCase();
  return locales.find((l) => l === v) ?? null;
}

/** Locale from the `locale` cookie, else the browser's language, else English. */
export async function getLocale(): Promise<Locale> {
  const fromCookie = pick((await cookies()).get("locale")?.value);
  if (fromCookie) return fromCookie;
  const accept = (await headers()).get("accept-language") ?? "";
  for (const part of accept.split(",")) {
    const l = pick(part.trim());
    if (l) return l;
  }
  return "en";
}

export async function getMessages(): Promise<{ locale: Locale; t: Messages }> {
  const locale = await getLocale();
  return { locale, t: dict[locale] };
}
