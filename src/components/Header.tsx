import Link from "next/link";
import type { Locale, Messages } from "@/lib/i18n";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { signOut } from "@/app/login/actions";
import { isCrewUser } from "@/lib/crew";

export async function Header({ t, locale, active }: { t: Messages; locale: Locale; active: "map" | "journal" | "log" | "plan" | "weather" | "expenses" }) {
  const crew = await isCrewUser();
  const tab = (href: string, label: string, on: boolean) => (
    <Link href={href} className={`shrink-0 rounded-md px-2.5 py-1.5 text-sm ${on ? "bg-white/20 font-medium" : "text-sky-100 hover:bg-white/10"}`}>
      {label}
    </Link>
  );
  return (
    <header className="z-10 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 bg-sky-900 px-3 py-2 text-white" style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}>
      <nav className="order-2 -mx-1 flex w-full gap-1 overflow-x-auto px-1 sm:order-none sm:w-auto">
        {tab("/", t.navMap, active === "map")}
        {tab("/journal", t.navJournal, active === "journal")}
        {crew && tab("/log", t.navLog, active === "log")}
        {tab("/plan", t.navPlan, active === "plan")}
        {tab("/weather", t.navWeather, active === "weather")}
        {crew && tab("/expenses", t.navExpenses, active === "expenses")}
      </nav>
      <div className="ml-auto flex items-center gap-2">
        <div className="rounded bg-white/90 p-0.5">
          <LanguageSwitcher current={locale} />
        </div>
        <form action={signOut}>
          <button className="text-xs text-sky-100 hover:text-white">{t.logout}</button>
        </form>
      </div>
    </header>
  );
}
