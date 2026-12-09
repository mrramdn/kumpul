import { ArrowLeft, QrCode } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getDictionary } from "@/i18n";
import { format } from "@/i18n/format";
import { CheckInButton } from "@/components/check-in-button";
import { Pill } from "@/components/plan-ui";
import { buttonClass, cardClass, pageClass } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { getEvent, listAttendance } from "@/lib/events";
import { initials } from "@/lib/format";
import { isUuid } from "@/lib/http";
import { formatStamp } from "@/lib/time";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.checkin.title, robots: { index: false } };
}

/** Daftar hadir: hanya pemilik acara dan admin. Akun lain (dan alamat yang tidak ada) mendapat 404. */
export default async function AttendancePage({ params }: PageProps<"/acara/[id]/hadir">) {
  const { id } = await params;
  const [t, user] = await Promise.all([getDictionary(), getCurrentUser()]);
  if (!user) redirect(`/masuk?lanjut=${encodeURIComponent(`/acara/${id}/hadir`)}`);
  const event = isUuid(id) ? await getEvent(id.toLowerCase()) : null;
  if (!event || (event.ownerId !== user.id && !user.isAdmin)) notFound();

  const attendees = await listAttendance(event.id);
  const checkedIn = attendees.filter((item) => item.checkedInAt !== null).length;
  const percent = attendees.length === 0 ? 0 : Math.round((checkedIn / attendees.length) * 100);

  return (
    <div className={pageClass}>
      <Link href={`/acara/${event.id}`} className={buttonClass("ghost", "small", "-ml-3")}>
        <ArrowLeft aria-hidden className="size-4" />
        {t.checkin.backToEvent}
      </Link>
      <h1 className="mt-4 type-h1">{t.checkin.title}</h1>
      <p className="mt-1 type-small break-words text-muted-foreground">{event.title}</p>
      <p className="mt-1 type-small text-muted-foreground">{t.checkin.subtitle}</p>

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <section className={`${cardClass} p-6 sm:p-7`}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="type-title">{format(t.checkin.rate, { checked: checkedIn, total: attendees.length })}</h2>
            <span className="type-title tabular-nums">{percent}%</span>
          </div>
          <div
            role="progressbar"
            aria-label={t.checkin.title}
            aria-valuenow={checkedIn}
            aria-valuemin={0}
            aria-valuemax={attendees.length}
            className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-secondary"
          >
            <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
          </div>

          {attendees.length === 0 ? (
            <p className="mt-6 type-small text-muted-foreground">{t.checkin.empty}</p>
          ) : (
            <ul className="mt-6 divide-y divide-border overflow-hidden rounded-lg border border-border">
              {attendees.map((person) => (
                <li key={person.id} className="flex min-h-14 items-center gap-3 px-4 py-2">
                  <span
                    aria-hidden
                    className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary type-caption"
                  >
                    {initials(person.name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate type-ui">{person.name}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Pill tone={person.checkedInAt ? "success" : "neutral"}>
                        {person.checkedInAt ? t.checkin.present : t.checkin.absent}
                      </Pill>
                      {person.checkedInAt && (
                        <span className="type-caption text-muted-foreground">
                          {format(t.checkin.presentAt, { time: formatStamp(person.checkedInAt, t.locale) })}
                        </span>
                      )}
                    </span>
                  </span>
                  <CheckInButton
                    eventId={event.id}
                    registrationId={person.id}
                    name={person.name}
                    checkedIn={person.checkedInAt !== null}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className={`${cardClass} p-6`}>
          <h2 className="flex items-center gap-2 type-title">
            <QrCode aria-hidden className="size-4 text-muted-foreground" />
            {t.checkin.scanTitle}
          </h2>
          <p className="mt-2 type-small text-muted-foreground">{t.checkin.scanHint}</p>
        </aside>
      </div>
    </div>
  );
}
