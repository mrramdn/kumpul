import { cardClass, pageClass } from "@/components/ui";

export default function Loading() {
  return (
    <div className={pageClass} aria-busy>
      <div className="h-10 w-56 max-w-full animate-pulse rounded-full bg-secondary" />
      <div className="mt-3 mb-6 h-5 w-96 max-w-full animate-pulse rounded-full bg-secondary" />
      <div className={`${cardClass} h-96 max-w-4xl animate-pulse`} />
    </div>
  );
}
