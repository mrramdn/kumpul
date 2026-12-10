import { requireUser } from "@/lib/auth";
import { createEvent, listEvents, type EventFilter } from "@/lib/events";
import { ApiError, handle, json, readJson } from "@/lib/http";
import { eventFromPlanSchema, eventSchema } from "@/lib/validation";

const FILTERS: EventFilter[] = ["upcoming", "past", "all"];

export const GET = handle(async (request) => {
  const when = new URL(request.url).searchParams.get("when") ?? "all";
  if (!FILTERS.includes(when as EventFilter)) throw new ApiError(400, "INVALID_FILTER");
  return json(await listEvents(when as EventFilter));
});

/**
 * Akun yang sedang masuk membuat acara dan menjadi pemiliknya. Dengan `planId`, acara diterbitkan dari rencana
 * milik akun itu dan rencananya menautkan ke acara baru.
 */
export const POST = handle(async (request, _context, t) => {
  const user = await requireUser();
  const body = await readJson(request);
  const input = eventSchema(t).parse(body);
  const { planId } = eventFromPlanSchema(t).parse(body);
  const event = await createEvent(user.id, input, planId);
  return json(event, { status: 201, headers: { Location: `/api/events/${event.id}` } });
});
