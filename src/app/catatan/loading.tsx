import { cardClass, pageClass } from "@/components/ui";

export default function Loading() {
  return (
    <div className={pageClass} aria-busy>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="h-10 w-52 max-w-full animate-pulse rounded-full bg-secondary" />
          <div className="mt-3 h-5 w-96 max-w-full animate-pulse rounded-full bg-secondary" />
        </div>
        <div className="h-9 w-36 animate-pulse rounded-full bg-secondary" />
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:items-start">
        <div className={`${cardClass} space-y-3 p-5`}>
          {[0, 1, 2].map((item) => (
            <div key={item} className="h-20 animate-pulse rounded-xl bg-secondary" />
          ))}
        </div>
        <div className={`${cardClass} h-96 animate-pulse`} />
      </div>
    </div>
  );
}
