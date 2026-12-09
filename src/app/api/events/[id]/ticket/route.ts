import { requireUser } from "@/lib/auth";
import { eventExists, findMyTicket } from "@/lib/events";
import { ApiError, handle, json, parseId } from "@/lib/http";
import { originOf } from "@/lib/origin";

type Context = RouteContext<"/api/events/[id]/ticket">;

/** Tiket akun ini di acara tersebut: kode, tautan check-in (isi QR), dan waktu hadir. Hanya milik sendiri. */
export const GET = handle(async (request, context: Context, t) => {
  const user = await requireUser();
  const id = parseId((await context.params).id, t.fields.eventId);
  const ticket = await findMyTicket(id, user.id);
  if (!ticket) {
    throw new ApiError(404, (await eventExists(id)) ? "REGISTRATION_NOT_FOUND" : "EVENT_NOT_FOUND");
  }
  return json(
    {
      ticket: ticket.ticket,
      checkInUrl: `${originOf(request.headers)}/acara/${id}/hadir/${ticket.ticket}`,
      checkedInAt: ticket.checkedInAt,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
