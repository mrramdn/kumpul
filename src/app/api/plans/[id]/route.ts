import { getCurrentUser, requireUser } from "@/lib/auth";
import { ApiError, handle, json, noContent, parseId, readJson } from "@/lib/http";
import { deletePlan, getPlan, getPlanPreview, updatePlan } from "@/lib/plans";
import { planUpdateSchema } from "@/lib/validation";

type Context = RouteContext<"/api/plans/[id]">;

/**
 * Peserta mendapat rencana lengkap (access "member"). Siapa pun yang memegang tautan, termasuk tamu,
 * mendapat pratinjau saja (access "preview"): judul, pembuat, status, dan jumlah.
 */
export const GET = handle(async (_request, context: Context, t) => {
  const id = parseId((await context.params).id, t.fields.planId);
  const user = await getCurrentUser();
  const headers = { "Cache-Control": "no-store" };
  const plan = user ? await getPlan(user.id, id) : null;
  if (plan) return json({ access: "member", plan }, { headers });
  const preview = await getPlanPreview(user?.id ?? null, id);
  if (!preview) throw new ApiError(404, "PLAN_NOT_FOUND");
  return json({ access: "preview", plan: preview }, { headers });
});

/** Pembuat rencana mengubah judul dan deskripsi. */
export const PUT = handle(async (request, context: Context, t) => {
  const user = await requireUser();
  const id = parseId((await context.params).id, t.fields.planId);
  const input = planUpdateSchema(t).parse(await readJson(request));
  return json(await updatePlan(user.id, id, input));
});

export const DELETE = handle(async (_request, context: Context, t) => {
  const user = await requireUser();
  await deletePlan(user.id, parseId((await context.params).id, t.fields.planId));
  return noContent();
});
