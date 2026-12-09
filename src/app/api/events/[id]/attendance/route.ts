import { requireUser } from "@/lib/auth";
import { assertCanManage, listAttendance } from "@/lib/events";
import { handle, json, parseId } from "@/lib/http";

type Context = RouteContext<"/api/events/[id]/attendance">;

/** Daftar hadir: pendaftar, siapa yang sudah hadir, dan persentasenya. Hanya pemilik acara dan admin. */
export const GET = handle(async (_request, context: Context, t) => {
  const user = await requireUser();
  const id = parseId((await context.params).id, t.fields.eventId);
  await assertCanManage(id, user);
  const attendees = await listAttendance(id);
  const checkedIn = attendees.filter((item) => item.checkedInAt !== null).length;
  return json(
    {
      total: attendees.length,
      checkedIn,
      rate: attendees.length === 0 ? 0 : Math.round((checkedIn / attendees.length) * 1000) / 10,
      attendees,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
});

/**
 * Hanya pemeriksaan hak: 204 bila akun ini pemilik acara atau admin, tanpa membaca daftar hadir.
 * Dipakai proxy sebelum membuka halaman kehadiran.
 */
export const HEAD = handle(
  async (_request, context: Context, t) => {
    const user = await requireUser();
    const id = parseId((await context.params).id, t.fields.eventId);
    await assertCanManage(id, user);
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  },
  { quiet: true },
);
