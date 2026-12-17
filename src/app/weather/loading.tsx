import { Bar, CardSkeleton, PageSkeleton } from "@/components/Skeleton";

export default function Loading() {
  return (
    <PageSkeleton>
      <Bar className="h-3.5 w-1/2" />
      <Bar className="h-9 w-3/5" />
      <Bar className="mt-1 h-14 w-full rounded-[14px]" />
      <Bar className="mt-2 h-5 w-4/5" />
      <Bar className="h-[170px] w-full rounded-2xl" />
      <CardSkeleton />
      <CardSkeleton />
      <CardSkeleton />
    </PageSkeleton>
  );
}
