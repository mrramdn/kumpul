import { cardClass, pageClass } from "@/components/ui";

// Tampil sementara halaman Tanya memuat kuota dan status layanan dari server.
export default function Loading() {
  return (
    <div className={pageClass} aria-busy>
      <div className="max-w-6xl">
        <div className="h-10 w-32 animate-pulse rounded-full bg-secondary" />
        <div className="mt-3 h-5 w-96 max-w-full animate-pulse rounded-full bg-secondary" />

        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className={`${cardClass} h-80 animate-pulse`} />
          <div className="space-y-4">
            <div className={`${cardClass} h-32 animate-pulse`} />
            <div className={`${cardClass} h-64 animate-pulse`} />
            <div className={`${cardClass} h-32 animate-pulse`} />
          </div>
        </div>
      </div>
    </div>
  );
}
