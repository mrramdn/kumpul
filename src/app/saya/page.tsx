import { ArrowRight, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getDictionary } from "@/i18n";
import { format } from "@/i18n/format";
import { DeleteAccount } from "@/components/delete-account";
import { dayLabel, EventCard } from "@/components/event-card";
import { PlanCard } from "@/components/plan-card";
import { Pill } from "@/components/plan-ui";
import { buttonClass, cardClass, pageClass } from "@/components/ui";
import { aiEnabled } from "@/lib/ai/client";
import { getCurrentUser } from "@/lib/auth";
import { listEventsAttendedBy, listEventsOwnedBy, listWaitlistedBy, type Event } from "@/lib/events";
import { listNotes } from "@/lib/notes";
import { listMyPlans } from "@/lib/plans";
import { remainingQuota } from "@/lib/quota";
import { formatDayMonth } from "@/lib/time";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.mine.title };
}

const PLAN_LIMIT = 6;
const NOTE_LIMIT = 5;
const PAST_LIMIT = 5;

type Role = { kind: "owner" } | { kind: "attending" } | { kind: "waiting"; position: number };

/** Dasbor: acara mendatang, rencana (yang menunggu jawaban dulu), catatan terbaru, kuota AI, dan akun. */
export default async function DashboardPage() {
  const [t, user] = await Promise.all([getDictionary(), getCurrentUser()]);
  if (!user) redirect("/masuk?lanjut=/saya");
  const ai = aiEnabled();
  const [owned, attended, waitlisted, plans, notes, quota] = await Promise.all([
    listEventsOwnedBy(user.id),
    listEventsAttendedBy(user.id),
    listWaitlistedBy(user.id),
    listMyPlans(user.id),
    listNotes(user.id),
    ai ? remainingQuota(user.id) : null,
  ]);
  const now = new Date();

  // Satu acara muncul sekali: penyelenggara lebih dulu, lalu terdaftar, lalu daftar tunggu.
  const roles = new Map<string, { event: Event; role: Role }>();
  for (const item of waitlisted)
    roles.set(item.event.id, { event: item.event, role: { kind: "waiting", position: item.position } });
  for (const event of attended) roles.set(event.id, { event, role: { kind: "attending" } });
  for (const event of owned) roles.set(event.id, { event, role: { kind: "owner" } });
  const all = [...roles.values()];
  const upcoming = all.filter((item) => item.event.endsAt >= now).sort((a, b) => +a.event.startsAt - +b.event.startsAt);
  const past = all
    .filter((item) => item.event.endsAt < now)
    .sort((a, b) => +b.event.startsAt - +a.event.startsAt)
    .slice(0, PAST_LIMIT);

  const roleLabel = (role: Role) =>
    role.kind === "owner"
      ? t.mine.roleOwner
      : role.kind === "attending"
        ? t.mine.roleAttending
        : format(t.mine.roleWaiting, { position: role.position });

  const waitingPlans = plans.filter((plan) => plan.unansweredCount > 0);
  const shownPlans = [
    ...waitingPlans,
    ...plans.filter((plan) => plan.unansweredCount === 0 && plan.status === "open"),
    ...plans.filter((plan) => plan.status === "final"),
  ].slice(0, PLAN_LIMIT);

  const heading = (title: string, count?: number, link?: { href: string; label: string }) => (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 pt-10 pb-4">
      <h2 className="type-title">
        {title}
        {count !== undefined && <span className="ml-2 type-small text-muted-foreground">({count})</span>}
      </h2>
      {link && (
        <Link href={link.href} className="inline-flex items-center gap-1 type-small font-medium hover:underline">
          {link.label}
          <ArrowRight aria-hidden className="size-4" />
        </Link>
      )}
    </div>
  );

  return (
    <div className={pageClass}>
      <h1 className="type-h1">{t.mine.title}</h1>
      <p className="mt-1 type-small text-muted-foreground">{t.mine.subtitle}</p>

      {heading(t.mine.upcoming, upcoming.length, { href: "/", label: t.mine.findEvents })}
      {upcoming.length === 0 ? (
        <p className={`${cardClass} px-6 py-8 type-small text-muted-foreground`}>{t.mine.upcomingEmpty}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {upcoming.map(({ event, role }) => (
            <div key={event.id} className="flex flex-col gap-2">
              <div>
                <Pill tone={role.kind === "waiting" ? "warning" : role.kind === "owner" ? "primary" : "success"}>
                  {roleLabel(role)}
                </Pill>
              </div>
              <EventCard event={event} t={t} now={now} day={dayLabel(event.startsAt, now, t)} />
            </div>
          ))}
        </div>
      )}

      {heading(t.mine.plans, plans.length, { href: "/rencana", label: t.mine.plansAll })}
      {shownPlans.length === 0 ? (
        <div className={`${cardClass} flex flex-wrap items-center justify-between gap-4 px-6 py-8`}>
          <p className="type-small text-muted-foreground">{t.mine.plansEmpty}</p>
          <Link href="/rencana/baru" className={buttonClass("primary", "small")}>
            {t.plan.newPlan}
          </Link>
        </div>
      ) : (
        <>
          {waitingPlans.length > 0 && <p className="mb-3 type-small text-muted-foreground">{t.mine.plansWaiting}</p>}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {shownPlans.map((plan) => (
              <PlanCard key={plan.id} plan={plan} t={t} />
            ))}
          </div>
        </>
      )}

      <div className="grid gap-x-4 lg:grid-cols-2">
        <section>
          {heading(t.mine.notes, undefined, { href: "/catatan", label: t.mine.notesAll })}
          {notes.length === 0 ? (
            <p className={`${cardClass} px-6 py-8 type-small text-muted-foreground`}>{t.mine.notesEmpty}</p>
          ) : (
            <ul className={`${cardClass} divide-y divide-border overflow-hidden`}>
              {notes.slice(0, NOTE_LIMIT).map((note) => (
                <li key={note.id}>
                  <Link
                    href={`/catatan?buka=${note.id}`}
                    className="flex items-baseline justify-between gap-4 px-5 py-3 transition-colors hover:bg-accent/50"
                  >
                    <span className="min-w-0">
                      <span className="block truncate type-ui">{note.title}</span>
                      {(note.eventTitle ?? note.planTitle) && (
                        <span className="block truncate type-caption text-muted-foreground">
                          {note.eventTitle ?? note.planTitle}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 type-caption text-muted-foreground">
                      {formatDayMonth(note.updatedAt, t.locale)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          {heading(t.mine.quota)}
          <div className={`${cardClass} p-6`}>
            {quota ? (
              <>
                <p className="flex items-center gap-2 type-ui">
                  <Sparkles aria-hidden className="size-4 text-primary" />
                  {format(t.mine.quotaLeft, { remaining: quota.remaining, limit: quota.limit })}
                </p>
                <div
                  role="progressbar"
                  aria-label={t.mine.quota}
                  aria-valuenow={quota.used}
                  aria-valuemin={0}
                  aria-valuemax={quota.limit}
                  className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-secondary"
                >
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${quota.limit === 0 ? 100 : Math.min(100, (quota.used / quota.limit) * 100)}%` }}
                  />
                </div>
                <p className="mt-3 type-small text-muted-foreground">{t.mine.quotaHint}</p>
              </>
            ) : (
              <p className="type-small text-muted-foreground">{t.mine.quotaOff}</p>
            )}
          </div>
        </section>
      </div>

      {past.length > 0 && (
        <>
          {heading(t.mine.history)}
          <ul className={`${cardClass} divide-y divide-border overflow-hidden`}>
            {past.map(({ event, role }) => (
              <li key={event.id}>
                <Link
                  href={`/acara/${event.id}`}
                  className="flex items-baseline justify-between gap-4 px-5 py-3 transition-colors hover:bg-accent/50"
                >
                  <span className="min-w-0">
                    <span className="block truncate type-ui">{event.title}</span>
                    <span className="block type-caption text-muted-foreground">{roleLabel(role)}</span>
                  </span>
                  <span className="shrink-0 type-caption text-muted-foreground">
                    {formatDayMonth(event.startsAt, t.locale)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      {heading(t.mine.account)}
      <section className={`${cardClass} p-6 sm:p-7`}>
        <p className="type-small">{format(t.mine.signedInAs, { name: user.name, email: user.email })}</p>
        <p className="mt-1 mb-5 type-small text-muted-foreground">{t.mine.deleteAccountText}</p>
        <DeleteAccount />
      </section>
    </div>
  );
}
