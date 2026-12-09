"use client";

import { ArrowUpRight, CalendarDays, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { format } from "@/i18n/format";
import { sendJson } from "@/lib/client-api";
import { useDictionary } from "./dictionary-provider";
import { FormMessage, TextArea, TextField } from "./field";
import { buttonClass, cardClass } from "./ui";

const MAX_BODY_LENGTH = 4000;

export type EditableNote = {
  id: string;
  title: string;
  body: string;
  eventId: string | null;
  eventTitle: string | null;
  updatedLabel: string;
};

/**
 * Editor catatan pribadi di /catatan.
 * Tanpa prop note = mode catatan baru (POST); dengan note = mode ubah/hapus (PUT/DELETE).
 */
export function NoteEditor({ note, notice }: { note: EditableNote | null; notice?: string | null }) {
  const t = useDictionary();
  const router = useRouter();
  const [title, setTitle] = useState(note?.title ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(notice ?? null);

  const busy = saving || deleting;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setConfirming(false);
    setErrors({});
    setMessage(null);

    const save = (eventId: string | null) =>
      sendJson<{ id: string }>(
        note ? `/api/notes/${note.id}` : "/api/notes",
        note ? "PUT" : "POST",
        { title, body, eventId },
        t.error.network,
      );
    let result = await save(note?.eventId ?? null);
    // Acaranya dihapus setelah halaman ini dibuka: database sudah melepas tautannya, jadi simpan tanpa tautan.
    if (!result.ok && result.status === 404 && result.fields.eventId && note?.eventId) {
      result = await save(null);
    }

    if (result.ok) {
      setSaving(false);
      router.push(`/catatan?buka=${result.data.id}`);
      router.refresh();
      return;
    }

    setSaving(false);
    setErrors(result.fields);
    setMessage(result.message);
  }

  async function remove() {
    if (!note) return;
    setDeleting(true);
    setErrors({});
    setMessage(null);

    const result = await sendJson(`/api/notes/${note.id}`, "DELETE", undefined, t.error.network);
    if (result.ok) {
      router.push("/catatan");
      router.refresh();
      return;
    }

    setDeleting(false);
    setConfirming(false);
    setMessage(result.message);
  }

  return (
    <form onSubmit={submit} noValidate className={`${cardClass} space-y-5 p-6 sm:p-7`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="type-title">{note ? t.notes.editNoteTitle : t.notes.newNoteTitle}</h2>
        {note && (
          <span className="type-caption text-muted-foreground">
            {format(t.notes.updatedAt, { time: note.updatedLabel })}
          </span>
        )}
      </div>

      {note?.eventId && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-secondary px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <CalendarDays aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <p className="type-caption text-muted-foreground">{t.notes.linkedEvent}</p>
              <p className="truncate type-ui">{note.eventTitle ?? note.eventId}</p>
            </div>
          </div>
          <Link href={`/acara/${note.eventId}`} className={buttonClass("ghost", "small")}>
            {t.notes.openEvent}
            <ArrowUpRight aria-hidden className="size-4" />
          </Link>
        </div>
      )}

      <TextField
        label={t.fields.title}
        name="title"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        placeholder={t.notes.titlePlaceholder}
        required
        maxLength={120}
        disabled={busy}
        error={errors.title}
      />

      <div>
        <TextArea
          label={t.fields.noteBody}
          name="body"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder={t.notes.bodyPlaceholder}
          rows={10}
          maxLength={MAX_BODY_LENGTH}
          disabled={busy}
          error={errors.body}
        />
        <p className="mt-1.5 text-right type-caption text-muted-foreground">
          {body.length}/{MAX_BODY_LENGTH}
        </p>
      </div>

      <FormMessage message={message} />

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <button type="submit" disabled={busy} className={buttonClass("primary")}>
          {saving ? t.notes.saving : note ? t.notes.saveChanges : t.notes.save}
        </button>

        {note &&
          (confirming ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="type-small">{t.notes.deleteConfirm}</span>
              <button type="button" disabled={busy} onClick={remove} className={buttonClass("destructive", "small")}>
                {deleting ? t.notes.deleting : t.notes.deleteYes}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirming(false)}
                className={buttonClass("ghost", "small")}
              >
                {t.form.cancel}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirming(true)}
              className={buttonClass("secondary", "small")}
            >
              <Trash2 aria-hidden className="size-4" />
              {t.notes.delete}
            </button>
          ))}
      </div>
    </form>
  );
}
