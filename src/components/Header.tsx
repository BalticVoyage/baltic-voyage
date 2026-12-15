import Link from "next/link";
import type { Locale, Messages } from "@/lib/i18n";
import { isCrewUser } from "@/lib/crew";

type Active = "map" | "journal" | "log" | "plan" | "weather" | "expenses";

const ICON: Record<string, React.ReactNode> = {
  today: (
    <>
      <path d="M12 3 L12 17" />
      <path d="M12 4 L19 15 L12 15" />
      <path d="M4 19 C8 21 16 21 20 19" />
    </>
  ),
  journal: (
    <>
      <path d="M5 4 H15 L19 8 V20 H5Z" />
      <path d="M9 12 H15" />
      <path d="M9 16 H13" />
    </>
  ),
  weather: (
    <>
      <path d="M3 9 H15 A3 3 0 1 0 12 6" />
      <path d="M3 14 H19 A3 3 0 1 1 16 17" />
    </>
  ),
  route: (
    <>
      <circle cx="6" cy="18" r="2" />
      <circle cx="18" cy="6" r="2" />
      <path d="M8 18 C14 18 10 6 16 6" strokeDasharray="3 3" />
    </>
  ),
  crew: (
    <>
      <path d="M4 5 H20 V19 H4Z" />
      <path d="M8 9 H16" />
      <path d="M8 13 H16" />
      <path d="M8 17 H12" />
    </>
  ),
};

/**
 * The tab bar at the bottom of every signed-in screen (the name stays from the old top header).
 * Family members see four tabs; the crew also gets the log and costs.
 */
export async function Header({ t, active }: { t: Messages; locale?: Locale; active: Active }) {
  const crew = await isCrewUser();
  const tabs = [
    { id: "today", href: "/", label: t.navToday, on: active === "map" },
    { id: "journal", href: "/journal", label: t.navJournal, on: active === "journal" },
    { id: "weather", href: "/weather/plan", label: t.navWeather, on: active === "weather" },
    { id: "route", href: "/plan", label: t.navRoute, on: active === "plan" },
    ...(crew ? [{ id: "crew", href: "/log", label: t.navCrew, on: active === "log" || active === "expenses" }] : []),
  ];
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 grid border-t border-rule bg-white px-1 pt-1.5"
      style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))`, paddingBottom: "max(10px, env(safe-area-inset-bottom))" }}
    >
      {tabs.map((x) => (
        <Link
          key={x.id}
          href={x.href}
          aria-current={x.on ? "page" : undefined}
          className={`flex min-h-12 flex-col items-center justify-center gap-0.5 text-xs no-underline ${x.on ? "font-bold text-magenta" : "text-muted"}`}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {ICON[x.id]}
          </svg>
          {x.label}
        </Link>
      ))}
    </nav>
  );
}
