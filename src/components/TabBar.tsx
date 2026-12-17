"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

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

export type TabLabels = { today: string; journal: string; weather: string; route: string; crew: string };

const tabOf = (path: string) =>
  path === "/" ? "today" : path.startsWith("/journal") ? "journal" : path.startsWith("/weather") ? "weather" : path.startsWith("/plan") ? "route" : path.startsWith("/log") || path.startsWith("/expenses") ? "crew" : null;

/**
 * The tab bar at the bottom of every signed-in screen. It lives in the root layout, so it stays
 * put while a page loads, and the tapped tab lights up at once. Family members see four tabs.
 */
export function TabBar({ labels, crew }: { labels: TabLabels; crew: boolean }) {
  const path = usePathname();
  // The tab tapped last, until the address has changed to it.
  const [pending, setPending] = useState<{ id: string; from: string } | null>(null);
  if (path.startsWith("/login") || path.startsWith("/auth")) return null;
  const active = pending && pending.from === path ? pending.id : tabOf(path);
  const tabs = [
    { id: "today", href: "/", label: labels.today },
    { id: "journal", href: "/journal", label: labels.journal },
    { id: "weather", href: "/weather/plan", label: labels.weather },
    { id: "route", href: "/plan", label: labels.route },
    ...(crew ? [{ id: "crew", href: "/log", label: labels.crew }] : []),
  ];
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 grid border-t border-rule bg-white px-1 pt-1.5"
      style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))`, paddingBottom: "max(10px, env(safe-area-inset-bottom))" }}
    >
      {tabs.map((x) => {
        const on = active === x.id;
        return (
          <Link
            key={x.id}
            href={x.href}
            onClick={() => setPending({ id: x.id, from: path })}
            aria-current={on ? "page" : undefined}
            className={`flex min-h-12 flex-col items-center justify-center gap-0.5 text-xs no-underline ${on ? "font-bold text-magenta" : "text-muted"}`}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {ICON[x.id]}
            </svg>
            {x.label}
          </Link>
        );
      })}
    </nav>
  );
}
