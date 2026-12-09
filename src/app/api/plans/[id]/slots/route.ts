import { requireUser } from "@/lib/auth";
import { handle, json, parseId, readJson } from "@/lib/http";
import { addSlot } from "@/lib/plans";
import { slotSchema } from "@/lib/validation";

type Context = RouteContext<"/api/plans/[id]/slots">;

/** Pembuat rencana menambah usulan waktu selama rencana terbuka. Menjawab rencana setelah diubah. */
export const POST = handle(async (request, context: Context, t) => {
  const user = await requireUser();
  const id = parseId((await context.params).id, t.fields.planId);
  const input = slotSchema(t).parse(await readJson(request));
  return json(await addSlot(user.id, id, input), { status: 201 });
});
