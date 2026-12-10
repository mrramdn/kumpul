import { requireUser } from "@/lib/auth";
import { handle, json, parseId, readJson } from "@/lib/http";
import { createNote, listNotes } from "@/lib/notes";
import { noteSchema } from "@/lib/validation";

/** Catatan milik akun yang sedang masuk. ?eventId= atau ?planId= membatasi ke catatan untuk satu acara atau rencana. */
export const GET = handle(async (request, _context, t) => {
  const user = await requireUser();
  const params = new URL(request.url).searchParams;
  const eventId = params.get("eventId");
  const planId = params.get("planId");
  return json(
    await listNotes(user.id, {
      eventId: eventId ? parseId(eventId, t.fields.eventId) : undefined,
      planId: planId ? parseId(planId, t.fields.planId) : undefined,
    }),
  );
});

export const POST = handle(async (request, _context, t) => {
  const user = await requireUser();
  const input = noteSchema(t).parse(await readJson(request));
  const note = await createNote(user.id, input);
  return json(note, { status: 201, headers: { Location: `/api/notes/${note.id}` } });
});
