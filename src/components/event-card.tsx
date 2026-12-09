import { Clock, MapPin } from "lucide-react";
import Link from "next/link";
import type { Dictionary } from "@/i18n/id";
import { format } from "@/i18n/format";
import { eventCategory } from "@/lib/event-category";
import { eventStatus } from "@/lib/event-status";
import type { Event } from "@/lib/events";
import { dayKey, formatDayMonth, formatTimeRange, formatWeekday, TIME_ZONE } from "@/lib/time";
import { AttendeeAvatars } from "./attendee-avatars";
import { CategoryChip, categoryTintClass } from "./category-icon";
import { StatusBadge } from "./status-badge";
import { cardClass } from "./ui";

/** "Hari ini", "Besok", atau "Sabtu, 24 Okt". */
export function dayLabel(date: Date, now: Date, t: Dictionary) {
  const day = dayKey(date);
  if (day === dayKey(now)) return t.time.today;
  if (day === dayKey(new Date(now.getTime() + 24 * 60 * 60 * 1000))) return t.time.tomorrow;
  return `${formatWeekday(date, t.locale)}, ${formatDayMonth(date, t.locale)}`;
}

export function goingLabel(event: Pick<Event, "registeredCount" | "capacity">, t: Dictionary) {
  return event.capacity === null
    ? format(t.event.going, { count: event.registeredCount })
    : format(t.event.goingOf, { count: event.registeredCount, capacity: event.capacity });
}

function dateTileParts(date: Date, locale: string) {
  const weekday = new Intl.DateTimeFormat(locale, { timeZone: TIME_ZONE, weekday: "short" }).format(date);
  const dayNumber = new Intl.DateTimeFormat(locale, { timeZone: TIME_ZONE, day: "numeric" }).format(date);
  const month = new Intl.DateTimeFormat(locale, { timeZone: TIME_ZONE, month: "short" }).format(date);
  return { weekday, dayNumber, month };
}

export function EventCard({ event, t, now, day }: { event: Event; t: Dictionary; now: Date; day: string }) {
  const status = eventStatus(event, now);
  const isPast = status.kind === "ended";
  const category = eventCategory({ title: event.title, description: event.description, host: event.host });
  const tile = dateTileParts(event.startsAt, t.locale);
  const fillPercent =
    event.capacity !== null && event.capacity > 0
      ? Math.min(Math.round((event.registeredCount / event.capacity) * 100), 100)
      : null;

  return (
    <Link
      href={`/acara/${event.id}`}
      className={`group ${cardClass} flex h-full min-w-0 flex-col p-5 transition-[border-color,box-shadow,transform,opacity] hover:-translate-y-0.5 hover:border-input hover:shadow-md focus-visible:border-primary sm:p-6 ${
        isPast ? "opacity-75 hover:opacity-100 focus-visible:opacity-100" : ""
      }`}
    >
      <div className="flex items-start gap-3.5">
        <div
          aria-hidden
          className={`flex w-14 shrink-0 flex-col items-center justify-center rounded-xl px-1.5 py-2 text-center ${categoryTintClass(category)}`}
        >
          <span className="type-caption uppercase opacity-80">{tile.weekday}</span>
          <span className="my-0.5 type-h2 leading-none tabular-nums">{tile.dayNumber}</span>
          <span className="type-caption uppercase opacity-85">{tile.month}</span>
        </div>

        <div className="min-w-0 flex-1">
          <CategoryChip category={category} t={t} />
          <p className="mt-2 truncate type-ui text-foreground">{day}</p>
          <p className="mt-0.5 flex items-center gap-1.5 type-caption text-muted-foreground">
            <Clock aria-hidden className="size-3.5 shrink-0" />
            <span className="truncate">{formatTimeRange(event.startsAt, event.endsAt, t.locale)}</span>
          </p>
        </div>
      </div>

      <h3 className="mt-4 type-title break-words transition-colors group-hover:text-primary">{event.title}</h3>
      <p className="mt-1 truncate type-small text-muted-foreground">{format(t.event.by, { host: event.host })}</p>
      <p className="mt-2.5 flex items-center gap-1.5 type-small text-muted-foreground">
        <MapPin aria-hidden className="size-4 shrink-0" />
        <span className="truncate">{event.location}</span>
      </p>

      <div className="mt-auto pt-5">
        {event.capacity !== null && (
          <div className="mb-3.5">
            <div className="mb-1.5 flex items-center justify-between gap-2 type-caption text-muted-foreground">
              <span>{goingLabel(event, t)}</span>
              {fillPercent !== null && <span className="tabular-nums">{fillPercent}%</span>}
            </div>
            <progress
              aria-hidden
              className="capacity-bar"
              data-status={status.kind}
              value={Math.min(event.registeredCount, event.capacity)}
              max={event.capacity}
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <StatusBadge status={status} t={t} />
          {event.capacity === null ? (
            <span className="flex items-center gap-2.5">
              <AttendeeAvatars names={event.firstAttendees} total={event.registeredCount} />
              <span className="type-caption text-muted-foreground">{goingLabel(event, t)}</span>
            </span>
          ) : (
            <AttendeeAvatars names={event.firstAttendees} total={event.registeredCount} />
          )}
        </div>
      </div>
    </Link>
  );
}
