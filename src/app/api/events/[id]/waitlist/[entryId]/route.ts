import { requireUser } from "@/lib/auth";
import { deleteWaitlistEntry } from "@/lib/events";
import { handle, noContent, parseId } from "@/lib/http";

type Context = RouteContext<"/api/events/[id]/waitlist/[entryId]">;

/** Keluar dari daftar tunggu (oleh orang itu sendiri), atau pemilik acara (atau admin) mengeluarkannya. */
export const DELETE = handle(async (_request, context: Context, t) => {
  const user = await requireUser();
  const params = await context.params;
  await deleteWaitlistEntry(parseId(params.id, t.fields.eventId), parseId(params.entryId, t.fields.waitlistId), user);
  return noContent();
});
