import Link from "next/link";
import type { Messages } from "@/lib/i18n";

/** Log | Costs switch at the top of the crew's own screens. */
export function CrewTabs({ t, active }: { t: Messages; active: "log" | "costs" }) {
  const tab = (href: string, label: string, on: boolean) => (
    <Link href={href} aria-current={on ? "page" : undefined} className={`flex min-h-9 items-center rounded-full px-4 text-sm ${on ? "bg-ink font-bold text-white" : "text-ink"}`}>
      {label}
    </Link>
  );
  return (
    <nav aria-label={t.navCrew} className="flex self-start rounded-full border border-rule p-[3px]">
      {tab("/log", t.navLog, active === "log")}
      {tab("/expenses", t.navExpenses, active === "costs")}
    </nav>
  );
}
