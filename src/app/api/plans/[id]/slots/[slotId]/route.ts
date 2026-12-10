import { requireUser } from "@/lib/auth";
import { handle, noContent, parseId } from "@/lib/http";
import { removeSlot } from "@/lib/plans";

type Context = RouteContext<"/api/plans/[id]/slots/[slotId]">;

/** Pembuat rencana menghapus usulan waktu selama rencana terbuka; jawaban untuk waktu itu ikut terhapus. */
export const DELETE = handle(async (_request, context: Context, t) => {
  const user = await requireUser();
  const params = await context.params;
  await removeSlot(user.id, parseId(params.id, t.fields.planId), parseId(params.slotId, t.fields.slotId));
  return noContent();
});
