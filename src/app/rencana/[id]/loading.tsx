import { cardClass, pageClass } from "@/components/ui";

export default function Loading() {
  return (
    <div className={pageClass} aria-busy>
      <div className="h-9 w-40 animate-pulse rounded-full bg-secondary" />
      <div className={`${cardClass} mt-4 space-y-4 p-6 sm:p-7`}>
        <div className="h-7 w-24 animate-pulse rounded-full bg-secondary" />
        <div className="h-10 w-96 max-w-full animate-pulse rounded-full bg-secondary" />
        <div className="h-5 w-64 max-w-full animate-pulse rounded-full bg-secondary" />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="space-y-4">
          <div className={`${cardClass} space-y-3 p-4 sm:p-7`}>
            {[0, 1, 2].map((item) => (
              <div key={item} className="h-24 animate-pulse rounded-xl bg-secondary" />
            ))}
          </div>
          <div className={`${cardClass} h-56 animate-pulse`} />
        </div>
        <div className="space-y-4">
          <div className={`${cardClass} h-64 animate-pulse`} />
          <div className={`${cardClass} h-48 animate-pulse`} />
        </div>
      </div>
    </div>
  );
}
