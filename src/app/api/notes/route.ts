import { requireUser } from "@/lib/auth";
import { handle, json, parseId, readJson } from "@/lib/http";
import { createNote, listNotes } from "@/lib/notes";
import { noteSchema } from "@/lib/validation";

/** Catatan milik akun yang sedang masuk. ?eventId= membatasi ke catatan untuk satu acara. */
export const GET = handle(async (request, _context, t) => {
  const user = await requireUser();
  const eventId = new URL(request.url).searchParams.get("eventId");
  return json(await listNotes(user.id, { eventId: eventId ? parseId(eventId, t.fields.eventId) : undefined }));
});

export const POST = handle(async (request, _context, t) => {
  const user = await requireUser();
  const input = noteSchema(t).parse(await readJson(request));
  const note = await createNote(user.id, input);
  return json(note, { status: 201, headers: { Location: `/api/notes/${note.id}` } });
});
