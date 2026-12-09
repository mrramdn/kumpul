import { getEvent } from "@/lib/events";
import { ApiError, handle, parseId } from "@/lib/http";
import { buildIcs, icsResponse } from "@/lib/ics";
import { originOf } from "@/lib/origin";

type Context = RouteContext<"/api/events/[id]/ics">;

/** Berkas kalender (.ics) satu acara. Acara bersifat publik, jadi tidak perlu masuk. */
export const GET = handle(async (request, context: Context, t) => {
  const event = await getEvent(parseId((await context.params).id, t.fields.eventId));
  if (!event) throw new ApiError(404, "EVENT_NOT_FOUND");
  const url = `${originOf(request.headers)}/acara/${event.id}`;
  const body = buildIcs({
    uid: `acara-${event.id}`,
    title: event.title,
    description: [event.description, url].filter(Boolean).join("\n\n"),
    location: event.location,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    url,
  });
  return icsResponse(body, event.title);
});
