import { ArrowLeft, CalendarDays, Flag, Lock, MapPin, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getDictionary } from "@/i18n";
import { format } from "@/i18n/format";
import { AvailabilityTable } from "@/components/availability-table";
import { CalendarLink } from "@/components/calendar-link";
import { ConfirmRemoveButton } from "@/components/confirm-remove-button";
import { CopyLinkButton } from "@/components/copy-link-button";
import { JoinPlan, LeavePlan } from "@/components/join-plan";
import { NotePanel } from "@/components/note-panel";
import { PlaceVotes } from "@/components/place-votes";
import { PlanOwnerPanel } from "@/components/plan-owner-panel";
import { Pill, PlanStatusPill, plural, slotText } from "@/components/plan-ui";
import { buttonClass, cardClass, narrowPageClass, pageClass } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { initials } from "@/lib/format";
import { isUuid } from "@/lib/http";
import { listNotes } from "@/lib/notes";
import { getPlan, getPlanPreview } from "@/lib/plans";

// generateMetadata dan halaman sama-sama butuh datanya; cache() membuatnya cukup satu kali per request.
const loadAccess = cache(async (rawId: string) => {
  if (!isUuid(rawId)) return null;
  const id = rawId.toLowerCase();
  const user = await getCurrentUser();
  const plan = user ? await getPlan(user.id, id) : null;
  if (plan && user) return { user, plan, preview: null };
  const preview = await getPlanPreview(user?.id ?? null, id);
  return preview ? { user, plan: null, preview } : null;
});

export async function generateMetadata({ params }: PageProps<"/rencana/[id]">): Promise<Metadata> {
  const access = await loadAccess((await params).id).catch(() => null);
  const title = access?.plan?.title ?? access?.preview?.title;
  return title ? { title } : {};
}

export default async function PlanPage({ params }: PageProps<"/rencana/[id]">) {
  const { id } = await params;
  const [t, access] = await Promise.all([getDictionary(), loadAccess(id)]);
  if (!access) notFound();

  const { user, plan, preview } = access;

  // Belum menjadi peserta (atau tamu): hanya ringkasan.
  if (!plan || !user) {
    const info = preview!;
    return (
      <div className={narrowPageClass}>
        <section className={`${cardClass} p-6 sm:p-8`}>
          <PlanStatusPill status={info.status} t={t} />
          <h1 className="mt-4 type-h2 break-words">{info.title}</h1>
          <p className="mt-2 type-small text-muted-foreground">{format(t.plan.createdBy, { name: info.ownerName })}</p>
          <p className="mt-5 flex flex-wrap gap-x-5 gap-y-1 type-small">
            <span className="inline-flex items-center gap-1.5">
              <Users aria-hidden className="size-4 text-muted-foreground" />
              {plural(t.plan.participantsOne, t.plan.participants, info.participantCount)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays aria-hidden className="size-4 text-muted-foreground" />
              {plural(t.plan.slotsOne, t.plan.slots, info.slotCount)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin aria-hidden className="size-4 text-muted-foreground" />
              {plural(t.plan.placesOne, t.plan.places, info.placeCount)}
            </span>
          </p>

          <div className="mt-6 border-t border-border pt-6">
            <p className="flex items-start gap-2 type-small text-muted-foreground">
              <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{user ? t.plan.previewHint : t.plan.previewGuestHint}</span>
            </p>
            <div className="mt-5">
              {user ? (
                info.canJoin ? (
                  <JoinPlan planId={info.id} />
                ) : (
                  <p className="rounded-lg bg-secondary px-4 py-3 type-small">{t.plan.cannotJoin}</p>
                )
              ) : (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                  <Link
                    href={`/masuk?lanjut=${encodeURIComponent(`/rencana/${info.id}`)}`}
                    className={buttonClass("primary")}
                  >
                    {t.plan.loginToJoin}
                  </Link>
                  <span className="type-small text-muted-foreground">
                    {t.plan.noAccount}{" "}
                    <Link
                      href={`/daftar?lanjut=${encodeURIComponent(`/rencana/${info.id}`)}`}
                      className="font-medium text-foreground underline underline-offset-4"
                    >
                      {t.nav.register}
                    </Link>
                  </span>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    );
  }

  const notes = await listNotes(user.id, { planId: plan.id });
  const locked = plan.status === "final";
  const finalSlot = plan.slots.find((slot) => slot.id === plan.finalSlotId);
  const finalPlace = plan.places.find((place) => place.id === plan.finalPlaceId);
  const people = plan.participants.map((person) => ({ userId: person.userId, name: person.name }));
  // Tempat dengan suara terbanyak (yang paling awal bila sama), untuk pilihan bawaan saat menetapkan.
  const bestPlace = plan.places.reduce<(typeof plan.places)[number] | null>(
    (best, place) => (place.votes > (best?.votes ?? 0) ? place : best),
    null,
  );

  return (
    <div className={pageClass}>
      <Link href="/rencana" className={buttonClass("ghost", "small", "-ml-3")}>
        <ArrowLeft aria-hidden className="size-4" />
        {t.plan.back}
      </Link>

      <section className={`${cardClass} mt-4 p-6 sm:p-7`}>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0 flex-1 basis-80">
            <PlanStatusPill status={plan.status} t={t} />
            <h1 className="mt-4 type-h1 break-words">{plan.title}</h1>
            <p className="mt-2 type-small text-muted-foreground">
              {t.plan.by} <span className="font-medium text-foreground">{plan.ownerName}</span>
            </p>
            {plan.description && (
              <p className="mt-4 max-w-3xl type-body whitespace-pre-line break-words">{plan.description}</p>
            )}
          </div>
          <div className="space-y-2">
            <CopyLinkButton path={`/rencana/${plan.id}`} />
            <p className="max-w-xs type-caption text-muted-foreground">{t.plan.shareHint}</p>
          </div>
        </div>

        {locked && finalSlot && (
          <div className="mt-6 rounded-xl bg-secondary p-4 sm:p-5">
            <p className="flex items-center gap-2 type-ui">
              <Flag aria-hidden className="size-4" />
              {t.plan.finalTitle}
            </p>
            <dl className="mt-3 space-y-2 type-body">
              <div className="flex items-start gap-3">
                <dt className="sr-only">{t.fields.startsAt}</dt>
                <CalendarDays aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" />
                <dd>{slotText(finalSlot.startsAt, finalSlot.endsAt, t.locale)}</dd>
              </div>
              <div className="flex items-start gap-3">
                <dt className="sr-only">{t.fields.location}</dt>
                <MapPin aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" />
                <dd className={finalPlace ? "break-words" : "text-muted-foreground"}>
                  {finalPlace ? (
                    <>
                      {finalPlace.name}
                      {finalPlace.detail && <span className="text-muted-foreground"> · {finalPlace.detail}</span>}
                    </>
                  ) : (
                    t.plan.finalNoPlace
                  )}
                </dd>
              </div>
            </dl>
            <CalendarLink href={`/api/plans/${plan.id}/ics`} t={t} className="mt-4" />
          </div>
        )}
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 space-y-4">
          <section className={`${cardClass} p-4 sm:p-7`}>
            <h2 className="type-title">{t.plan.timesTitle}</h2>
            <p className="mt-1 mb-4 type-small text-muted-foreground">
              {locked ? t.plan.timesLocked : t.plan.timesHint}
            </p>
            <AvailabilityTable
              planId={plan.id}
              slots={plan.slots}
              participants={people}
              myUserId={user.id}
              bestSlotId={plan.bestSlotId}
              finalSlotId={plan.finalSlotId}
              locked={locked}
              canRemove={plan.isOwner}
            />
          </section>

          <section className={`${cardClass} p-4 sm:p-7`}>
            <h2 className="type-title">{t.plan.placesPanelTitle}</h2>
            <p className="mt-1 mb-4 type-small text-muted-foreground">
              {locked ? t.plan.placesLocked : t.plan.placesPanelHint}
            </p>
            <PlaceVotes
              planId={plan.id}
              places={plan.places}
              participants={people}
              myUserId={user.id}
              finalPlaceId={plan.finalPlaceId}
              locked={locked}
            />
          </section>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24">
          {plan.isOwner && (
            <PlanOwnerPanel
              planId={plan.id}
              status={plan.status}
              slots={plan.slots.map((slot) => ({ id: slot.id, startsAt: slot.startsAt, endsAt: slot.endsAt }))}
              places={plan.places.map((place) => ({ id: place.id, name: place.name }))}
              bestSlotId={plan.bestSlotId}
              bestPlaceId={bestPlace?.id ?? null}
              eventId={plan.eventId}
              slotCount={plan.slots.length}
            />
          )}

          <section className={`${cardClass} p-6`}>
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="type-title">{t.plan.participantsTitle}</h2>
              <span className="type-small text-muted-foreground">
                {plural(t.plan.participantsOne, t.plan.participants, plan.participants.length)}
              </span>
            </div>
            <ul className="mt-4 divide-y divide-border overflow-hidden rounded-lg border border-border">
              {plan.participants.map((person) => (
                <li key={person.userId} className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
                  <span
                    aria-hidden
                    className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary type-caption"
                  >
                    {initials(person.name)}
                  </span>
                  <span className="min-w-0 flex-1 truncate type-ui">
                    {person.name}
                    {person.userId === user.id && (
                      <span className="ml-2 type-caption text-muted-foreground">({t.plan.you})</span>
                    )}
                  </span>
                  {person.isOwner && <Pill>{t.plan.ownerBadge}</Pill>}
                  {plan.isOwner && !person.isOwner && (
                    <ConfirmRemoveButton
                      url={`/api/plans/${plan.id}/participants/${person.userId}`}
                      label={format(t.plan.removeParticipant, { name: person.name })}
                      confirmText={t.plan.removeParticipantConfirm}
                      confirmLabel={t.plan.remove}
                    />
                  )}
                </li>
              ))}
            </ul>
            {!plan.isOwner && <LeavePlan planId={plan.id} userId={user.id} />}
          </section>

          <NotePanel planId={plan.id} notes={notes} />
        </aside>
      </div>
    </div>
  );
}
