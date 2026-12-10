import { cardClass, pageClass } from "@/components/ui";

export default function Loading() {
  return (
    <div className={pageClass} aria-busy>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="h-10 w-40 max-w-full animate-pulse rounded-full bg-secondary" />
          <div className="mt-3 h-5 w-96 max-w-full animate-pulse rounded-full bg-secondary" />
        </div>
        <div className="h-9 w-36 animate-pulse rounded-full bg-secondary" />
      </div>
      <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {[0, 1, 2].map((item) => (
          <div key={item} className={`${cardClass} h-44 animate-pulse`} />
        ))}
      </div>
    </div>
  );
}
