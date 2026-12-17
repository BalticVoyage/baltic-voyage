// Placeholders shown the moment a screen is opened, while its data loads on the server.
// Static on purpose: Next.js prefetches them with the links, so they appear without waiting.

export function Bar({ className = "" }: { className?: string }) {
  return <span className={`block rounded-lg bg-mist motion-safe:animate-pulse ${className}`} />;
}

export function PageSkeleton({ children }: { children: React.ReactNode }) {
  return (
    <main className="with-tabs flex min-h-dvh flex-col" aria-busy="true">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-5 pt-[22px] pb-6">{children}</div>
    </main>
  );
}

/** A card like the day cards and journal entries: a line, a title, a strip, a few facts. */
export function CardSkeleton() {
  return (
    <div className="flex flex-col gap-2.5 rounded-2xl border border-rule p-3.5">
      <Bar className="h-3.5 w-2/5" />
      <Bar className="h-6 w-3/4" />
      <Bar className="h-6 w-full" />
      <Bar className="h-3 w-1/2" />
    </div>
  );
}
