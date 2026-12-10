import type { Dictionary } from "@/i18n/id";
import { buttonClass } from "./ui";

/** Unduh berkas .ics satu acara atau rencana; aplikasi kalender di perangkat membukanya. */
export function CalendarLink({ href, t, className = "" }: { href: string; t: Dictionary; className?: string }) {
  return (
    // <a> biasa, bukan <Link>: ini unduhan, bukan halaman, jadi tidak boleh di-prefetch oleh router.
    <a href={href} download className={buttonClass("secondary", "small", className)}>
      {t.calendar.add}
    </a>
  );
}
