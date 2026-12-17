import { Bar, CardSkeleton, PageSkeleton } from "@/components/Skeleton";

export default function Loading() {
  return (
    <PageSkeleton>
      <Bar className="h-3.5 w-1/3" />
      <Bar className="h-9 w-2/3" />
      <Bar className="mt-2 h-56 w-full rounded-2xl" />
      <CardSkeleton />
      <CardSkeleton />
    </PageSkeleton>
  );
}
