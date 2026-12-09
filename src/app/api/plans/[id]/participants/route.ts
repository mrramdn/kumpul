import { requireUser } from "@/lib/auth";
import { handle, json, parseId } from "@/lib/http";
import { joinPlan } from "@/lib/plans";

type Context = RouteContext<"/api/plans/[id]/participants">;

/** Bergabung lewat tautan. Tidak perlu body. Bergabung lagi saat sudah menjadi peserta tidak mengubah apa pun. */
export const POST = handle(async (_request, context: Context, t) => {
  const user = await requireUser();
  return json(await joinPlan(user.id, parseId((await context.params).id, t.fields.planId)));
});
