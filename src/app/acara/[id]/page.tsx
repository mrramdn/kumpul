import { ArrowLeft, CalendarDays, ClipboardCheck, MapPin, Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { cache } from "react";
import { getDictionary } from "@/i18n";
import { format } from "@/i18n/format";
import { CalendarLink } from "@/components/calendar-link";
import { ConfirmRemoveButton } from "@/components/confirm-remove-button";
import { goingLabel } from "@/components/event-card";
import { NotePanel } from "@/components/note-panel";
import { RegistrationPanel } from "@/components/registration-panel";
import { RemoveAttendeeButton } from "@/components/remove-attendee-button";
import { SimilarEvents } from "@/components/similar-events";
import { StatusBadge } from "@/components/status-badge";
import { TicketQr } from "@/components/ticket-qr";
import { buttonClass, cardClass, pageClass } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { eventStatus, registrationClosed } from "@/lib/event-status";
import { findMyTicket, getEvent, listRegistrations, listWaitlist } from "@/lib/events";
import { initials } from "@/lib/format";
import { isUuid } from "@/lib/http";
import { listNotes } from "@/lib/notes";
import { originOf } from "@/lib/origin";
import { similarEvents } from "@/lib/search";
import { formatFullDate, formatStamp, formatTimeRange } from "@/lib/time";

// generateMetadata dan halaman sama-sama butuh acaranya; cache() membuatnya cukup satu query per request.
const loadEvent = cache(async (id: string) => (isUuid(id) ? getEvent(id.toLowerCase()) : null));

export async function generateMetadata({ params }: PageProps<"/acara/[id]">): Promise<Metadata> {
  const event = await loadEvent((await params).id).catch(() => null);
  return event ? { title: event.title, description: event.description.slice(0, 160) } : {};
}

export default async function EventPage({ params }: PageProps<"/acara/[id]">) {
  const event = await loadEvent((await params).id);
  if (!event) notFound();

  const [t, registrations, waitlist, user, similar] = await Promise.all([
    getDictionary(),
    listRegistrations(event.id),
    listWaitlist(event.id),
    getCurrentUser(),
    similarEvents(event.id).catch(() => []),
  ]);
  const notes = user ? await listNotes(user.id, { eventId: event.id }) : [];
  const status = eventStatus(event, new Date());
  const isOwner = user?.id === event.ownerId;
  const canManage = isOwner || user?.isAdmin === true;
  const mine = user ? registrations.find((registration) => registration.userId === user.id) : undefined;
  const waiting = user ? waitlist.find((entry) => entry.userId === user.id) : undefined;
  const panel = isOwner
    ? ({ kind: "owner" } as const)
    : mine
      ? ({ kind: "registered", registrationId: mine.id, canCancel: status.kind !== "ended" } as const)
      : waiting
        ? ({ kind: "waitlisted", entryId: waiting.id, position: waiting.position } as const)
        : status.kind === "ended"
          ? ({ kind: "closed" } as const)
          : !user
            ? ({ kind: "guest" } as const)
            : registrationClosed(status)
              ? ({ kind: "full" } as const)
              : ({ kind: "open", name: user.name, email: user.email } as const);
  // Tiket (kode QR) hanya untuk pendaftar sendiri, selama acaranya belum selesai.
  const ticket = mine && status.kind !== "ended" && user ? await findMyTicket(event.id, user.id) : null;
  const checkInUrl = ticket ? `${originOf(await headers())}/acara/${event.id}/hadir/${ticket.ticket}` : null;

  return (
    <div className={pageClass}>
      <Link href="/" className={buttonClass("ghost", "small", "-ml-3")}>
        <ArrowLeft aria-hidden className="size-4" />
        {t.event.back}
      </Link>

      {/* lg: dua kolom (isi | pendaftaran). xl: tiga kolom (isi | peserta | pendaftaran). */}
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_24rem]">
        <div className="space-y-4 lg:col-start-1 lg:row-start-1">
          <section className={`${cardClass} p-6 sm:p-7`}>
            <StatusBadge status={status} t={t} />
            <h1 className="mt-4 type-h1 break-words">{event.title}</h1>
            <p className="mt-2 type-small text-muted-foreground">
              {t.event.hostedBy} <span className="font-medium text-foreground">{event.host}</span>
            </p>
            <dl className="mt-6 space-y-4">
              <div className="flex gap-3">
                <dt className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary">
                  <CalendarDays aria-hidden className="size-4" />
                  <span className="sr-only">{t.fields.startsAt}</span>
                </dt>
                <dd>
                  <p className="type-ui">{formatFullDate(event.startsAt, t.locale)}</p>
                  <p className="type-small text-muted-foreground">
                    {formatTimeRange(event.startsAt, event.endsAt, t.locale)}
                  </p>
                </dd>
              </div>
              <div className="flex gap-3">
                <dt className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary">
                  <MapPin aria-hidden className="size-4" />
                  <span className="sr-only">{t.fields.location}</span>
                </dt>
                <dd className="flex items-center type-ui break-words">{event.location}</dd>
              </div>
            </dl>
            <CalendarLink href={`/api/events/${event.id}/ics`} t={t} className="mt-6" />
          </section>

          <section className={`${cardClass} p-6 sm:p-7`}>
            <h2 className="type-title">{t.event.about}</h2>
            <p
              className={`mt-3 type-body whitespace-pre-line break-words ${event.description ? "" : "text-muted-foreground"}`}
            >
              {event.description || t.event.noDescription}
            </p>
          </section>
        </div>

        <div className="space-y-4 lg:col-start-1 lg:row-start-2 xl:col-start-2 xl:row-start-1">
          <section className={`${cardClass} p-6 sm:p-7`}>
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="type-title">{t.event.attendees}</h2>
              <span className="type-small text-muted-foreground">{goingLabel(event, t)}</span>
            </div>
            {registrations.length === 0 ? (
              <p className="mt-3 type-small text-muted-foreground">{t.event.noAttendees}</p>
            ) : (
              <ul className="mt-4 divide-y divide-border overflow-hidden rounded-lg border border-border">
                {registrations.map((registration) => (
                  <li key={registration.id} className="flex min-h-14 items-center gap-3 px-4 py-2">
                    <span
                      aria-hidden
                      className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary type-caption"
                    >
                      {initials(registration.name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate type-ui">
                        {registration.name}
                        {registration.userId === user?.id && (
                          <span className="ml-2 type-caption text-muted-foreground">({t.event.you})</span>
                        )}
                      </span>
                      {/* Email peserta hanya untuk pemilik acara dan admin. */}
                      {canManage && (
                        <span className="block truncate type-caption text-muted-foreground">{registration.email}</span>
                      )}
                    </span>
                    {canManage && (
                      <RemoveAttendeeButton
                        eventId={event.id}
                        registrationId={registration.id}
                        name={registration.name}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {canManage && waitlist.length > 0 && (
            <section className={`${cardClass} p-6 sm:p-7`}>
              <div className="flex items-baseline justify-between gap-4">
                <h2 className="type-title">{t.event.waitlistTitle}</h2>
                <span className="type-small text-muted-foreground">
                  {format(t.event.waitlistCount, { count: waitlist.length })}
                </span>
              </div>
              <p className="mt-1 type-small text-muted-foreground">{t.event.waitlistHint}</p>
              <ol className="mt-4 divide-y divide-border overflow-hidden rounded-lg border border-border">
                {waitlist.map((entry) => (
                  <li key={entry.id} className="flex min-h-14 items-center gap-3 px-4 py-2">
                    <span
                      aria-hidden
                      className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary type-caption tabular-nums"
                    >
                      {entry.position}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate type-ui">{entry.name}</span>
                      <span className="block truncate type-caption text-muted-foreground">{entry.email}</span>
                    </span>
                    <ConfirmRemoveButton
                      url={`/api/events/${event.id}/waitlist/${entry.id}`}
                      label={format(t.event.removeWaiting, { name: entry.name })}
                      confirmText={t.event.removeWaitingConfirm}
                      confirmLabel={t.event.remove}
                    />
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1 xl:col-start-3 xl:row-span-1">
          <section className={`${cardClass} p-6`}>
            <h2 className="type-title">{t.registration.title}</h2>
            {event.capacity === null ? (
              <p className="mt-1 type-small text-muted-foreground">{t.registration.unlimited}</p>
            ) : (
              <div className="mt-3">
                <p className="mb-2 flex justify-between gap-2 type-small">
                  <span>
                    {format(t.registration.spotsLeft, { left: status.spotsLeft ?? 0, capacity: event.capacity })}
                  </span>
                  <span className="text-muted-foreground">
                    {event.registeredCount}/{event.capacity}
                  </span>
                </p>
                <div
                  role="progressbar"
                  aria-label={t.registration.title}
                  aria-valuenow={event.registeredCount}
                  aria-valuemin={0}
                  aria-valuemax={event.capacity}
                  className="h-1.5 w-full overflow-hidden rounded-full bg-secondary"
                >
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${Math.min(100, (event.registeredCount / event.capacity) * 100)}%` }}
                  />
                </div>
              </div>
            )}
            {waitlist.length > 0 && (
              <p className="mt-3 type-small text-muted-foreground">
                {format(t.event.waitlistCount, { count: waitlist.length })}
              </p>
            )}
            <RegistrationPanel eventId={event.id} state={panel} />
          </section>

          {ticket && checkInUrl && (
            <section className={`${cardClass} p-6`}>
              <h2 className="type-title">{t.checkin.ticketTitle}</h2>
              <p className="mt-1 type-small text-muted-foreground">{t.checkin.ticketHint}</p>
              <div className="mx-auto mt-4 size-48 overflow-hidden rounded-lg border border-border">
                <TicketQr value={checkInUrl} label={format(t.checkin.qrLabel, { title: event.title })} />
              </div>
              <p className="mt-3 text-center type-caption break-all text-muted-foreground">
                {format(t.checkin.ticketCode, { code: ticket.ticket.slice(0, 8).toUpperCase() })}
              </p>
              <p role="status" className="mt-3 rounded-lg bg-secondary px-4 py-3 type-small">
                {ticket.checkedInAt
                  ? format(t.checkin.checkedInAt, { time: formatStamp(ticket.checkedInAt, t.locale) })
                  : t.checkin.notYet}
              </p>
            </section>
          )}

          {canManage && (
            <section className={`${cardClass} p-6`}>
              <h2 className="type-title">{t.event.manage}</h2>
              <p className="mt-1 type-small text-muted-foreground">{t.event.manageHint}</p>
              <div className="mt-5 flex flex-wrap gap-2">
                <Link href={`/acara/${event.id}/ubah`} className={buttonClass("secondary", "small")}>
                  <Pencil aria-hidden className="size-4" />
                  {t.event.edit}
                </Link>
                <Link href={`/acara/${event.id}/hadir`} className={buttonClass("secondary", "small")}>
                  <ClipboardCheck aria-hidden className="size-4" />
                  {t.checkin.open}
                </Link>
              </div>
            </section>
          )}

          {user && <NotePanel eventId={event.id} notes={notes} />}
        </aside>
      </div>

      <SimilarEvents events={similar} t={t} />
    </div>
  );
}
