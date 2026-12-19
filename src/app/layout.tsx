import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Next, Newsreader } from "next/font/google";
import { getMessages } from "@/lib/i18n";
import { isCrewUser } from "@/lib/crew";
import { TabBar } from "@/components/TabBar";
import { OfflineReady } from "@/components/OfflineReady";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

const atkinson = Atkinson_Hyperlegible_Next({ subsets: ["latin", "latin-ext"], variable: "--font-atkinson", display: "swap", adjustFontFallback: false });
const newsreader = Newsreader({ subsets: ["latin", "latin-ext"], style: ["normal", "italic"], variable: "--font-newsreader", display: "swap" });

export const metadata: Metadata = {
  title: "Baltic Voyage",
  description: "Our family sailing journal, summer 2027",
  appleWebApp: { capable: true, title: "Voyage", statusBarStyle: "default" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [{ locale, t }, crew] = await Promise.all([getMessages(), isCrewUser()]);
  return (
    <html lang={locale} className={`h-full antialiased ${atkinson.variable} ${newsreader.variable}`}>
      <body className="flex min-h-full flex-col font-sans">
        {children}
        <OfflineReady />
        <TabBar crew={crew} labels={{ today: t.navToday, journal: t.navJournal, weather: t.navWeather, route: t.navRoute, crew: t.navCrew }} />
      </body>
    </html>
  );
}
