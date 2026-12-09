import { requireUser } from "@/lib/auth";
import { handle, json, noContent, parseId, readJson } from "@/lib/http";
import { deleteNote, getNote, updateNote } from "@/lib/notes";
import { noteSchema } from "@/lib/validation";

type Context = RouteContext<"/api/notes/[id]">;

// Catatan akun lain dijawab 404 (bukan 403): database tidak mengembalikan barisnya sama sekali.

export const GET = handle(async (_request, context: Context, t) => {
  const user = await requireUser();
  return json(await getNote(user.id, parseId((await context.params).id, t.fields.noteId)));
});

export const PUT = handle(async (request, context: Context, t) => {
  const user = await requireUser();
  const id = parseId((await context.params).id, t.fields.noteId);
  const input = noteSchema(t).parse(await readJson(request));
  return json(await updateNote(user.id, id, input));
});

export const DELETE = handle(async (_request, context: Context, t) => {
  const user = await requireUser();
  await deleteNote(user.id, parseId((await context.params).id, t.fields.noteId));
  return noContent();
});
