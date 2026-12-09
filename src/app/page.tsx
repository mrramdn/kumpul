import { CalendarPlus, MessageSquareText, Plus, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary, type Dictionary } from "@/i18n";
import { dayLabel, EventCard } from "@/components/event-card";
import { buttonClass, cardClass, pageClass } from "@/components/ui";
import { listEvents, type Event } from "@/lib/events";
import { dayKey } from "@/lib/time";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.home.title };
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const segmentClass =
  "inline-flex h-9 items-center rounded-full px-4 type-ui text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:bg-card aria-[current=page]:text-foreground aria-[current=page]:shadow-sm";

/** Mengelompokkan acara mendatang menjadi Minggu ini, Bulan ini, dan Nanti menurut tanggal mulai WIB. */
function groupUpcomingEvents(events: Event[], now: Date, t: Dictionary) {
  const nowKey = dayKey(now);
  const weekEndKey = dayKey(new Date(now.getTime() + 6 * ONE_DAY_MS));
  const nowMonth = nowKey.slice(0, 7);

  const thisWeek: Event[] = [];
  const thisMonth: Event[] = [];
  const later: Event[] = [];

  for (const event of events) {
    const startKey = dayKey(event.startsAt);
    if (startKey <= weekEndKey) {
      thisWeek.push(event);
    } else if (startKey.slice(0, 7) === nowMonth) {
      thisMonth.push(event);
    } else {
      later.push(event);
    }
  }

  return [
    { key: "this-week", label: t.home.groupThisWeek, events: thisWeek },
    { key: "this-month", label: t.home.groupThisMonth, events: thisMonth },
    { key: "later", label: t.home.groupLater, events: later },
  ].filter((group) => group.events.length > 0);
}

export default async function HomePage({ searchParams }: PageProps<"/">) {
  const t = await getDictionary();
  const past = (await searchParams).when === "past";
  const events = await listEvents(past ? "past" : "upcoming");
  const now = new Date();
  const groups = past ? [] : groupUpcomingEvents(events, now, t);

  return (
    <div className={pageClass}>
      <section className="hero-surface rounded-2xl border border-border p-6 sm:p-8 lg:p-10">
        <h1 className="max-w-2xl type-h2 sm:type-h1">{t.home.heroTitle}</h1>
        <p className="mt-2.5 max-w-2xl type-body text-muted-foreground">{t.home.heroSubtitle}</p>

        <form action="/cari" method="get" className="mt-6 flex max-w-2xl flex-col gap-2.5 sm:flex-row">
          <label htmlFor="home-search" className="sr-only">
            {t.home.searchLabel}
          </label>
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <input
              id="home-search"
              type="search"
              name="q"
              placeholder={t.home.searchPlaceholder}
              className="h-12 w-full rounded-full border border-input bg-card pr-5 pl-11 text-base placeholder:text-muted-foreground"
            />
          </div>
          <button type="submit" className={buttonClass("primary", "large", "w-full sm:w-auto")}>
            {t.home.searchSubmit}
          </button>
        </form>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <Link
            href="/tanya"
            className={buttonClass("secondary", "small", "border border-border bg-card hover:bg-accent")}
          >
            <MessageSquareText aria-hidden className="size-4 text-primary" />
            {t.home.shortcutAsk}
          </Link>
          <Link
            href="/acara/baru"
            className={buttonClass("secondary", "small", "border border-border bg-card hover:bg-accent")}
          >
            <Plus aria-hidden className="size-4 text-primary" />
            {t.home.shortcutCreate}
          </Link>
        </div>
      </section>

      <div className="mt-10 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="type-h2">{t.home.title}</h2>
          <p className="mt-1 type-small text-muted-foreground">{t.home.subtitle}</p>
        </div>
        <nav aria-label={t.home.title} className="inline-flex rounded-full bg-secondary p-1">
          <Link href="/" aria-current={past ? undefined : "page"} className={segmentClass}>
            {t.home.upcoming}
          </Link>
          <Link href="/?when=past" aria-current={past ? "page" : undefined} className={segmentClass}>
            {t.home.past}
          </Link>
        </nav>
      </div>

      {events.length === 0 ? (
        <div className={`${cardClass} mt-8 flex flex-col items-center gap-4 px-6 py-14 text-center`}>
          <CalendarPlus aria-hidden className="size-6 text-muted-foreground" />
          <p className="type-body text-muted-foreground">{past ? t.home.emptyPast : t.home.emptyUpcoming}</p>
          {!past && (
            <Link href="/acara/baru" className={buttonClass("primary", "small")}>
              {t.home.createFirst}
            </Link>
          )}
        </div>
      ) : past ? (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {events.map((event) => (
            <EventCard key={event.id} event={event} t={t} now={now} day={dayLabel(event.startsAt, now, t)} />
          ))}
        </div>
      ) : (
        <div className="mt-8 space-y-10">
          {groups.map((group) => (
            <section key={group.key}>
              <h3 className="mb-4 flex items-center gap-2 type-title">
                <span>{group.label}</span>
                <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-secondary px-2 type-caption text-muted-foreground tabular-nums">
                  {group.events.length}
                </span>
              </h3>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                {group.events.map((event) => (
                  <EventCard key={event.id} event={event} t={t} now={now} day={dayLabel(event.startsAt, now, t)} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
