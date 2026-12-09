import { requireUser } from "@/lib/auth";
import { findWaitlistEntry, getEvent, listWaitlist } from "@/lib/events";
import { ApiError, handle, json, parseId } from "@/lib/http";

type Context = RouteContext<"/api/events/[id]/waitlist">;

/**
 * Daftar tunggu acara. Pemilik acara dan admin melihat semuanya; akun lain hanya melihat dirinya sendiri
 * (kosong bila tidak sedang menunggu).
 */
export const GET = handle(async (_request, context: Context, t) => {
  const user = await requireUser();
  const event = await getEvent(parseId((await context.params).id, t.fields.eventId));
  if (!event) throw new ApiError(404, "EVENT_NOT_FOUND");
  const headers = { "Cache-Control": "no-store" };
  if (user.id === event.ownerId || user.isAdmin) return json(await listWaitlist(event.id), { headers });
  const mine = await findWaitlistEntry(event.id, user.id);
  return json(mine ? [mine] : [], { headers });
});
