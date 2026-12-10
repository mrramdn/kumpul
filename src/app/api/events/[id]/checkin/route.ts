import { requireUser } from "@/lib/auth";
import { assertCanManage, checkIn } from "@/lib/events";
import { handle, json, parseId, readJson } from "@/lib/http";
import { checkInSchema } from "@/lib/validation";

type Context = RouteContext<"/api/events/[id]/checkin">;

/**
 * Mencatat kehadiran satu pendaftar lewat `registrationId` (mengetuk nama) atau `ticket` (memindai QR).
 * Hanya pemilik acara dan admin. Mencatat dua kali tidak mengubah waktu hadir pertama.
 */
export const POST = handle(async (request, context: Context, t) => {
  const user = await requireUser();
  const id = parseId((await context.params).id, t.fields.eventId);
  // Pemilik dicek sebelum body dibaca, supaya akun lain tidak melihat pesan validasi.
  await assertCanManage(id, user);
  const target = checkInSchema(t).parse(await readJson(request));
  const result = await checkIn(id, user, target);
  return json({ ...result.attendance, alreadyCheckedIn: result.alreadyCheckedIn });
});
