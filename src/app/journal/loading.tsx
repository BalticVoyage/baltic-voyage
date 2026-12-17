import { Bar, CardSkeleton, PageSkeleton } from "@/components/Skeleton";

export default function Loading() {
  return (
    <PageSkeleton>
      <Bar className="h-9 w-1/2" />
      <Bar className="h-8 w-full" />
      <Bar className="h-3.5 w-3/4" />
      <div className="mt-4 flex flex-col gap-8 pl-9">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    </PageSkeleton>
  );
}
