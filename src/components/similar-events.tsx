import { CalendarDays, MapPin } from "lucide-react";
import Link from "next/link";
import type { Dictionary } from "@/i18n/id";
import type { SimilarEvent } from "@/lib/search";
import { formatDayMonth, formatTimeRange, formatWeekday } from "@/lib/time";
import { cardClass } from "./ui";

function formatEventDate(event: SimilarEvent, t: Dictionary) {
  return `${formatWeekday(event.startsAt, t.locale)}, ${formatDayMonth(event.startsAt, t.locale)} · ${formatTimeRange(event.startsAt, event.endsAt, t.locale)}`;
}

/** Kartu daftar acara mendatang yang maknanya paling mirip dengan acara yang sedang dibuka. */
export function SimilarEvents({ events, t }: { events: SimilarEvent[]; t: Dictionary }) {
  if (events.length === 0) return null;

  return (
    <section className={`${cardClass} mt-6 p-6 sm:p-7`} aria-labelledby="similar-events-heading">
      <h2 id="similar-events-heading" className="type-title">
        {t.similar.title}
      </h2>
      <p className="mt-1 type-small text-muted-foreground">{t.similar.subtitle}</p>

      <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {events.slice(0, 3).map((event) => (
          <li key={event.id} className="min-w-0">
            <Link
              href={`/acara/${event.id}`}
              className="flex h-full flex-col rounded-xl border border-border p-4 transition-colors hover:border-input hover:bg-accent/50 focus-visible:border-input"
            >
              <p className="type-ui break-words text-foreground">{event.title}</p>
              <p className="mt-2 flex items-start gap-1.5 type-small text-muted-foreground">
                <CalendarDays aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span className="min-w-0 break-words">{formatEventDate(event, t)}</span>
              </p>
              <p className="mt-1 flex items-start gap-1.5 type-small text-muted-foreground">
                <MapPin aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span className="min-w-0 break-words">{event.location}</span>
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
