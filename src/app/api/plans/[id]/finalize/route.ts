import { requireUser } from "@/lib/auth";
import { handle, json, parseId, readJson } from "@/lib/http";
import { finalizePlan, reopenPlan } from "@/lib/plans";
import { finalizeSchema } from "@/lib/validation";

type Context = RouteContext<"/api/plans/[id]/finalize">;

/** Pembuat rencana menetapkan waktu (dan tempat) dari rencana ini. Setelah itu jawaban dan suara dikunci. */
export const POST = handle(async (request, context: Context, t) => {
  const user = await requireUser();
  const id = parseId((await context.params).id, t.fields.planId);
  const input = finalizeSchema(t).parse(await readJson(request));
  return json(await finalizePlan(user.id, id, input));
});

/** Membuka kembali rencana yang sudah ditetapkan. */
export const DELETE = handle(async (_request, context: Context, t) => {
  const user = await requireUser();
  return json(await reopenPlan(user.id, parseId((await context.params).id, t.fields.planId)));
});
