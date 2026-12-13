import { requireCrew } from "@/lib/crew";

export default async function CrewOnlyLayout({ children }: { children: React.ReactNode }) {
  await requireCrew();
  return children;
}
