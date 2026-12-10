import { requireUser } from "@/lib/auth";
import { ApiError, handle, parseId } from "@/lib/http";
import { buildIcs, icsResponse } from "@/lib/ics";
import { originOf } from "@/lib/origin";
import { getPlan, getPlanPreview } from "@/lib/plans";

type Context = RouteContext<"/api/plans/[id]/ics">;

/** Berkas kalender (.ics) rencana yang sudah ditetapkan. Hanya peserta rencana. */
export const GET = handle(async (request, context: Context, t) => {
  const user = await requireUser();
  const id = parseId((await context.params).id, t.fields.planId);
  const plan = await getPlan(user.id, id);
  if (!plan) {
    // Rencana ada tetapi akun ini belum bergabung (403), atau memang tidak ada (404).
    if (await getPlanPreview(user.id, id)) throw new ApiError(403, "NOT_PLAN_MEMBER");
    throw new ApiError(404, "PLAN_NOT_FOUND");
  }
  const slot = plan.slots.find((item) => item.id === plan.finalSlotId);
  if (plan.status !== "final" || !slot) throw new ApiError(409, "PLAN_NOT_FINAL");
  const place = plan.places.find((item) => item.id === plan.finalPlaceId);
  const url = `${originOf(request.headers)}/rencana/${plan.id}`;
  const body = buildIcs({
    uid: `rencana-${plan.id}`,
    title: plan.title,
    description: [plan.description, url].filter(Boolean).join("\n\n"),
    location: place ? [place.name, place.detail].filter(Boolean).join(", ") : undefined,
    startsAt: slot.startsAt,
    endsAt: slot.endsAt,
    url,
  });
  return icsResponse(body, plan.title, { "Cache-Control": "private, no-store" });
});
