import { requireUser } from "@/lib/auth";
import { handle, json, parseId, readJson } from "@/lib/http";
import { setAvailability } from "@/lib/plans";
import { availabilitySchema } from "@/lib/validation";

type Context = RouteContext<"/api/plans/[id]/availability">;

/** Jawaban akun yang sedang masuk (yes, maybe, no) untuk satu atau beberapa waktu. Hanya jawaban sendiri. */
export const PUT = handle(async (request, context: Context, t) => {
  const user = await requireUser();
  const id = parseId((await context.params).id, t.fields.planId);
  const input = availabilitySchema(t).parse(await readJson(request));
  return json(await setAvailability(user.id, id, input));
});
