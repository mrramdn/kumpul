import { cardClass, pageClass } from "@/components/ui";

// Tampil sementara halaman pencarian mengambil hasil dari server.
export default function Loading() {
  return (
    <div className={pageClass} aria-busy>
      <div className="max-w-3xl">
        <div className="h-10 w-32 animate-pulse rounded-full bg-secondary" />
        <div className="mt-3 h-5 w-80 max-w-full animate-pulse rounded-full bg-secondary" />
        <div className="mt-6 flex gap-2">
          <div className="h-12 flex-1 animate-pulse rounded-full bg-secondary" />
          <div className="h-12 w-28 shrink-0 animate-pulse rounded-full bg-secondary" />
        </div>
        <div className="mt-4 h-11 w-64 max-w-full animate-pulse rounded-full bg-secondary" />
        <div className="mt-6 space-y-3">
          {[0, 1, 2].map((item) => (
            <div key={item} className={`${cardClass} h-40 animate-pulse`} />
          ))}
        </div>
      </div>
    </div>
  );
}
