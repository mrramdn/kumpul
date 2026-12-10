import { CalendarDays, MapPin, Users } from "lucide-react";
import Link from "next/link";
import type { Dictionary } from "@/i18n/id";
import { format } from "@/i18n/format";
import type { PlanSummary } from "@/lib/plans";
import { Pill, PlanStatusPill, plural, slotText } from "./plan-ui";
import { cardClass } from "./ui";

/** Kartu satu rencana di daftar /rencana. */
export function PlanCard({ plan, t }: { plan: PlanSummary; t: Dictionary }) {
  const final = plan.status === "final" && plan.finalStartsAt && plan.finalEndsAt;
  return (
    <Link
      href={`/rencana/${plan.id}`}
      className={`${cardClass} flex flex-col p-5 transition-colors hover:bg-accent/50 sm:p-6`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <PlanStatusPill status={plan.status} t={t} />
        {plan.unansweredCount > 0 && (
          <Pill tone="warning">{plural(t.plan.unansweredOne, t.plan.unanswered, plan.unansweredCount)}</Pill>
        )}
      </div>
      <h2 className="mt-4 type-title break-words">{plan.title}</h2>
      <p className="mt-1 type-small text-muted-foreground">
        {format(t.plan.createdBy, { name: plan.isOwner ? t.plan.you : plan.ownerName })}
      </p>

      {final ? (
        <dl className="mt-4 space-y-2 type-small">
          <div className="flex items-start gap-2">
            <dt className="sr-only">{t.fields.startsAt}</dt>
            <CalendarDays aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <dd>{slotText(plan.finalStartsAt!, plan.finalEndsAt!, t.locale)}</dd>
          </div>
          <div className="flex items-start gap-2">
            <dt className="sr-only">{t.fields.location}</dt>
            <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <dd className={plan.finalPlaceName ? "break-words" : "text-muted-foreground"}>
              {plan.finalPlaceName ?? t.plan.finalNoPlace}
            </dd>
          </div>
        </dl>
      ) : null}

      <p className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-5 type-caption text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <Users aria-hidden className="size-3.5" />
          {plural(t.plan.participantsOne, t.plan.participants, plan.participantCount)}
        </span>
        <span>{plural(t.plan.slotsOne, t.plan.slots, plan.slotCount)}</span>
        <span>{plural(t.plan.placesOne, t.plan.places, plan.placeCount)}</span>
      </p>
    </Link>
  );
}
