import { cardClass, pageClass } from "@/components/ui";

export default function Loading() {
  return (
    <div className={pageClass} aria-busy>
      <div className={`${cardClass} p-6 sm:p-8 lg:p-10`}>
        <div className="h-9 w-56 max-w-full animate-pulse rounded-full bg-secondary" />
        <div className="mt-4 h-5 w-full max-w-2xl animate-pulse rounded-full bg-secondary" />
        <div className="mt-2 h-5 w-4/5 max-w-xl animate-pulse rounded-full bg-secondary" />
      </div>
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className={`${cardClass} h-44 animate-pulse`} />
        ))}
      </div>
      <div className={`${cardClass} mt-6 h-44 animate-pulse`} />
    </div>
  );
}
