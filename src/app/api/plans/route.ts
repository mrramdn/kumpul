import { requireUser } from "@/lib/auth";
import { handle, json, readJson } from "@/lib/http";
import { createPlan, listMyPlans } from "@/lib/plans";
import { planSchema } from "@/lib/validation";

/** Rencana yang diikuti akun yang sedang masuk, termasuk buatannya sendiri. */
export const GET = handle(async () => {
  const user = await requireUser();
  return json(await listMyPlans(user.id), { headers: { "Cache-Control": "no-store" } });
});

/** Membuat rencana dengan 1-12 usulan waktu dan 0-12 usulan tempat. Pembuatnya otomatis menjadi peserta. */
export const POST = handle(async (request, _context, t) => {
  const user = await requireUser();
  const input = planSchema(t).parse(await readJson(request));
  const plan = await createPlan(user.id, input);
  return json(plan, { status: 201, headers: { Location: `/api/plans/${plan.id}` } });
});
