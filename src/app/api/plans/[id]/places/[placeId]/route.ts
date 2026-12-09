import { requireUser } from "@/lib/auth";
import { handle, noContent, parseId } from "@/lib/http";
import { removePlace } from "@/lib/plans";

type Context = RouteContext<"/api/plans/[id]/places/[placeId]">;

/** Pengusul tempat atau pembuat rencana menghapus tempat selama rencana terbuka; suaranya ikut terhapus. */
export const DELETE = handle(async (_request, context: Context, t) => {
  const user = await requireUser();
  const params = await context.params;
  await removePlace(user.id, parseId(params.id, t.fields.planId), parseId(params.placeId, t.fields.placeId));
  return noContent();
});
