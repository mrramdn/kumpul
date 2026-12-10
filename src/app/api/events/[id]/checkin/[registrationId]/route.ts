import { requireUser } from "@/lib/auth";
import { undoCheckIn } from "@/lib/events";
import { handle, json, parseId } from "@/lib/http";

type Context = RouteContext<"/api/events/[id]/checkin/[registrationId]">;

/** Membatalkan catatan hadir yang salah ketuk. Hanya pemilik acara dan admin. */
export const DELETE = handle(async (_request, context: Context, t) => {
  const user = await requireUser();
  const params = await context.params;
  return json(
    await undoCheckIn(
      parseId(params.id, t.fields.eventId),
      user,
      parseId(params.registrationId, t.fields.registrationId),
    ),
  );
});
