import Link from "next/link";
import type { Locale, Messages } from "@/lib/i18n";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { signOut } from "@/app/login/actions";

export function Header({ t, locale, active }: { t: Messages; locale: Locale; active: "map" | "journal" | "plan" }) {
  const tab = (href: string, label: string, on: boolean) => (
    <Link href={href} className={`rounded-md px-3 py-1.5 text-sm ${on ? "bg-white/20 font-medium" : "text-sky-100 hover:bg-white/10"}`}>
      {label}
    </Link>
  );
  return (
    <header className="z-10 flex items-center justify-between gap-2 bg-sky-900 px-3 py-2 text-white" style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}>
      <nav className="flex gap-1">
        {tab("/", t.navMap, active === "map")}
        {tab("/journal", t.navJournal, active === "journal")}
        {tab("/plan", t.navPlan, active === "plan")}
      </nav>
      <div className="flex items-center gap-2">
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
