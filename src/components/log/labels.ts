import type { Messages } from "@/lib/i18n";
import type { DayKind } from "@/lib/logDay";
import type { LogDayRow } from "@/lib/logView";

export const KIND_KEY: Record<DayKind, "kindSail" | "kindHarbour" | "kindAshore" | "kindMixed"> = { sail: "kindSail", harbour: "kindHarbour", ashore: "kindAshore", mixed: "kindMixed" };

export function dayTitle(row: LogDayRow | undefined, t: Messages) {
  if (!row) return t.logNoTrack;
  if ((row.kind === "sail" || row.kind === "mixed") && row.nm >= 1) return t.stageLine.replace("{from}", row.from_name ?? "?").replace("{to}", row.to_name ?? "?");
  if (row.kind === "ashore") return t.ashoreFrom.replace("{h}", row.from_name ?? "?");
  return t.harbourDayIn.replace("{h}", row.from_name ?? "?");
}
