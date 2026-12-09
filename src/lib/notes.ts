import { withUser } from "./db";
import { ApiError } from "./http";
import type { NoteInput } from "./validation";

// Semua query catatan berjalan lewat withUser, jadi Row Level Security di database yang menyaring
// baris milik pengguna. Sengaja tidak ada "WHERE owner_id = ..." tambahan: kalau kebijakan RLS hilang,
// uji otomatis akan langsung gagal, bukan tertutupi oleh filter di kode.

export type Note = {
  id: string;
  title: string;
  body: string;
  eventId: string | null;
  eventTitle: string | null;
  createdAt: Date;
  updatedAt: Date;
};

type NoteRow = {
  id: string;
  title: string;
  body: string;
  event_id: string | null;
  event_title: string | null;
  created_at: Date;
  updated_at: Date;
};

function toNote(row: NoteRow): Note {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    eventId: row.event_id,
    eventTitle: row.event_title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const SELECT_NOTE = `
  SELECT n.id, n.title, n.body, n.event_id, e.title AS event_title, n.created_at, n.updated_at
  FROM notes n
  LEFT JOIN events e ON e.id = n.event_id`;

function mapEventError(error: unknown): never {
  // 23503 = foreign_key_violation: acara yang dikaitkan tidak ada.
  if ((error as { code?: unknown }).code === "23503") throw new ApiError(404, "EVENT_NOT_FOUND", { field: "eventId" });
  throw error;
}

export async function listNotes(userId: string, options: { eventId?: string } = {}) {
  return withUser(userId, async (client) => {
    const values: unknown[] = [];
    let where = "";
    if (options.eventId) {
      values.push(options.eventId);
      where = "WHERE n.event_id = $1";
    }
    const { rows } = await client.query<NoteRow>(`${SELECT_NOTE} ${where} ORDER BY n.updated_at DESC, n.id`, values);
    return rows.map(toNote);
  });
}

export async function getNote(userId: string, id: string) {
  const note = await withUser(userId, async (client) => {
    const { rows } = await client.query<NoteRow>(`${SELECT_NOTE} WHERE n.id = $1`, [id]);
    return rows[0] ? toNote(rows[0]) : null;
  });
  // Catatan milik akun lain sama sekali tidak terlihat, jadi jawabannya 404, bukan 403:
  // keberadaannya pun tidak dibocorkan.
  if (!note) throw new ApiError(404, "NOTE_NOT_FOUND");
  return note;
}

export async function createNote(userId: string, input: NoteInput) {
  const id = await withUser(userId, async (client) => {
    const { rows } = await client
      .query<{ id: string }>(
        "INSERT INTO notes (owner_id, title, body, event_id) VALUES ($1, $2, $3, $4) RETURNING id",
        [userId, input.title, input.body, input.eventId],
      )
      .catch(mapEventError);
    return rows[0].id;
  });
  return getNote(userId, id);
}

export async function updateNote(userId: string, id: string, input: NoteInput) {
  const updated = await withUser(userId, async (client) => {
    const { rowCount } = await client
      .query("UPDATE notes SET title = $2, body = $3, event_id = $4, updated_at = now() WHERE id = $1", [
        id,
        input.title,
        input.body,
        input.eventId,
      ])
      .catch(mapEventError);
    return rowCount ?? 0;
  });
  if (updated === 0) throw new ApiError(404, "NOTE_NOT_FOUND");
  return getNote(userId, id);
}

export async function deleteNote(userId: string, id: string) {
  const deleted = await withUser(userId, async (client) => {
    const { rowCount } = await client.query("DELETE FROM notes WHERE id = $1", [id]);
    return rowCount ?? 0;
  });
  if (deleted === 0) throw new ApiError(404, "NOTE_NOT_FOUND");
}
