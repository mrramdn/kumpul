import { requireUser } from "@/lib/auth";
import { handle, json, parseId, readJson } from "@/lib/http";
import { addPlace } from "@/lib/plans";
import { placeSchema } from "@/lib/validation";

type Context = RouteContext<"/api/plans/[id]/places">;

/** Peserta mengusulkan tempat selama rencana terbuka. Menjawab rencana setelah diubah. */
export const POST = handle(async (request, context: Context, t) => {
  const user = await requireUser();
  const id = parseId((await context.params).id, t.fields.planId);
  const input = placeSchema(t).parse(await readJson(request));
  return json(await addPlace(user.id, id, input), { status: 201 });
});
