import { requireUser } from "@/lib/auth";
import { handle, json, parseId, readJson } from "@/lib/http";
import { setVotes } from "@/lib/plans";
import { votesSchema } from "@/lib/validation";

type Context = RouteContext<"/api/plans/[id]/votes">;

/** Tempat yang dipilih akun yang sedang masuk (boleh lebih dari satu); menggantikan pilihan sebelumnya. */
export const PUT = handle(async (request, context: Context, t) => {
  const user = await requireUser();
  const id = parseId((await context.params).id, t.fields.planId);
  const input = votesSchema(t).parse(await readJson(request));
  return json(await setVotes(user.id, id, input.placeIds));
});
