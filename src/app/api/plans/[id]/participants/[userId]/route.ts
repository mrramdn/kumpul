import { requireUser } from "@/lib/auth";
import { handle, noContent, parseId } from "@/lib/http";
import { leavePlan, removeParticipant } from "@/lib/plans";

type Context = RouteContext<"/api/plans/[id]/participants/[userId]">;

/** Id sendiri: keluar dari rencana. Id akun lain: pembuat rencana mengeluarkannya (tidak bisa bergabung lagi). */
export const DELETE = handle(async (_request, context: Context, t) => {
  const user = await requireUser();
  const params = await context.params;
  const id = parseId(params.id, t.fields.planId);
  const participantId = parseId(params.userId, t.fields.userId);
  if (participantId === user.id) await leavePlan(user.id, id);
  else await removeParticipant(user.id, id, participantId);
  return noContent();
});
