import { CalendarCheck } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDictionary } from "@/i18n";
import { format } from "@/i18n/format";
import { EventForm, type EventFormValues } from "@/components/event-form";
import { cardClass, pageClass } from "@/components/ui";
import { aiEnabled } from "@/lib/ai/client";
import { getCurrentUser } from "@/lib/auth";
import { isUuid } from "@/lib/http";
import { getPlan } from "@/lib/plans";
import { toLocalInput } from "@/lib/time";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.form.createTitle };
}

export default async function NewEventPage({ searchParams }: PageProps<"/acara/baru">) {
  const [t, user, query] = await Promise.all([getDictionary(), getCurrentUser(), searchParams]);
  const fromPlan = typeof query.rencana === "string" && isUuid(query.rencana) ? query.rencana.toLowerCase() : null;
  if (!user)
    redirect(`/masuk?lanjut=${encodeURIComponent(fromPlan ? `/acara/baru?rencana=${fromPlan}` : "/acara/baru")}`);

  // Dari "Terbitkan sebagai acara": hanya pembuat rencana yang sudah menetapkan waktunya dan belum menerbitkannya;
  // selain itu form kosong. Acara yang disimpan dari form ini ditautkan ke rencananya.
  const plan = fromPlan ? await getPlan(user.id, fromPlan) : null;
  const slot = plan?.isOwner && !plan.eventId ? plan.slots.find((item) => item.id === plan.finalSlotId) : undefined;
  const place = plan?.places.find((item) => item.id === plan.finalPlaceId);
  const defaults: Partial<EventFormValues> = { host: user.name };
  if (plan && slot) {
    defaults.title = plan.title;
    defaults.description = plan.description;
    defaults.startsAt = toLocalInput(slot.startsAt);
    defaults.endsAt = toLocalInput(slot.endsAt);
    if (place) defaults.location = (place.detail ? `${place.name}, ${place.detail}` : place.name).slice(0, 160);
  }

  return (
    <div className={pageClass}>
      <h1 className="type-h1">{t.form.createTitle}</h1>
      <p className="mt-1 mb-6 type-small text-muted-foreground">{t.form.createSubtitle}</p>
      {plan && slot && (
        <p className={`${cardClass} mb-4 flex items-start gap-3 px-5 py-4 type-small`}>
          <CalendarCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span>{format(t.plan.prefillNotice, { title: plan.title })}</span>
        </p>
      )}
      <EventForm defaults={defaults} planId={plan && slot ? plan.id : undefined} aiEnabled={aiEnabled()} />
    </div>
  );
}
