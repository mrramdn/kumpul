import { format } from "@/i18n/format";
import type { Dictionary } from "@/i18n/id";
import type { PlanStatus } from "@/lib/plans";
import { formatDayMonth, formatTimeRange, formatWeekday } from "@/lib/time";

// Potongan tampilan yang dipakai bersama oleh halaman dan komponen rencana. Tanpa akses database,
// jadi aman dipakai di server maupun di browser.

const DOT = {
  neutral: "bg-muted-foreground",
  success: "bg-success",
  warning: "bg-warning",
  primary: "bg-primary",
} as const;

/** Lencana kecil: titik berwarna + kata, tidak pernah warna saja. */
export function Pill({ tone = "neutral", children }: { tone?: keyof typeof DOT; children: React.ReactNode }) {
  return (
    <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-secondary px-2.5 type-caption whitespace-nowrap">
      <span aria-hidden className={`size-1.5 rounded-full ${DOT[tone]}`} />
      {children}
    </span>
  );
}

export function PlanStatusPill({ status, t }: { status: PlanStatus; t: Dictionary }) {
  return status === "final" ? (
    <Pill tone="primary">{t.plan.statusFinal}</Pill>
  ) : (
    <Pill tone="success">{t.plan.statusOpen}</Pill>
  );
}

/** "1 peserta" atau "{count} peserta": satu teks untuk tepat satu, satu lagi untuk selain itu. */
export function plural(one: string, many: string, count: number) {
  return count === 1 ? one : format(many, { count });
}

/** "Jumat" dan "24 Okt · 13.00–16.00 WIB": dua baris untuk satu usulan waktu. */
export function slotParts(startsAt: Date, endsAt: Date, locale: string) {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  return {
    day: formatWeekday(start, locale),
    detail: `${formatDayMonth(start, locale)} · ${formatTimeRange(start, end, locale)}`,
  };
}

/** "Jumat, 24 Okt · 13.00–16.00 WIB": satu baris, untuk pilihan dan teks bacaan layar. */
export function slotText(startsAt: Date, endsAt: Date, locale: string) {
  const parts = slotParts(startsAt, endsAt, locale);
  return `${parts.day}, ${parts.detail}`;
}
