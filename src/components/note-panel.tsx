"use client";

import { Lock } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { sendJson } from "@/lib/client-api";
import type { Note } from "@/lib/notes";
import { formatClock, formatDayMonth } from "@/lib/time";
import { useDictionary } from "./dictionary-provider";
import { FormMessage, TextArea, TextField } from "./field";
import { buttonClass, cardClass } from "./ui";

const MAX_BODY_LENGTH = 4000;

function firstLine(body: string) {
  return body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
}

/**
 * Kartu catatan pribadi pada halaman detail acara atau rencana (satu dari eventId dan planId).
 * Hanya dirender untuk pengguna yang masuk.
 */
export function NotePanel({ eventId, planId, notes }: { eventId?: string; planId?: string; notes: Note[] }) {
  const t = useDictionary();
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setErrors({});
    setMessage(null);

    const result = await sendJson<Note>(
      "/api/notes",
      "POST",
      planId ? { title, body, planId } : { title, body, eventId },
      t.error.network,
    );

    if (result.ok) {
      setPending(false);
      setTitle("");
      setBody("");
      router.refresh();
      return;
    }

    setPending(false);
    setErrors(result.fields);
    setMessage(result.message);
  }

  return (
    <section className={`${cardClass} p-6`}>
      <h2 className="type-title">{planId ? t.notes.planPanelTitle : t.notes.eventPanelTitle}</h2>
      <p className="mt-1 flex items-start gap-1.5 type-small text-muted-foreground">
        <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        <span>{t.notes.eventPanelPrivacy}</span>
      </p>

      {notes.length === 0 ? (
        <p className="mt-4 rounded-lg bg-secondary px-4 py-3 type-small text-muted-foreground">
          {planId ? t.notes.planPanelEmpty : t.notes.eventPanelEmpty}
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-border overflow-hidden rounded-lg border border-border">
          {notes.map((note) => {
            const preview = firstLine(note.body);
            const updatedAt = new Date(note.updatedAt);
            return (
              <li key={note.id}>
                <Link
                  href={`/catatan?buka=${note.id}`}
                  className="block px-4 py-3 transition-colors hover:bg-accent/60 focus-visible:bg-accent/60"
                >
                  <p className="truncate type-ui">{note.title}</p>
                  {preview && <p className="mt-0.5 truncate type-small text-muted-foreground">{preview}</p>}
                  <p className="mt-1 type-caption text-muted-foreground">
                    {formatDayMonth(updatedAt, t.locale)}, {formatClock(updatedAt, t.locale)} WIB
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <form onSubmit={submit} noValidate className="mt-5 space-y-4 border-t border-border pt-5">
        <TextField
          label={t.fields.title}
          name="title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={t.notes.titlePlaceholder}
          required
          maxLength={120}
          disabled={pending}
          error={errors.title}
        />

        <div>
          <TextArea
            label={t.fields.noteBody}
            name="body"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder={t.notes.bodyPlaceholder}
            rows={3}
            maxLength={MAX_BODY_LENGTH}
            disabled={pending}
            error={errors.body}
          />
          <p className="mt-1 text-right type-caption text-muted-foreground">
            {body.length}/{MAX_BODY_LENGTH}
          </p>
        </div>

        <FormMessage message={message} />

        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={pending} className={buttonClass("primary", "small")}>
            {pending ? t.notes.adding : t.notes.addForEvent}
          </button>
          <Link href="/catatan" className={buttonClass("ghost", "small")}>
            {t.notes.viewAll}
          </Link>
        </div>
      </form>
    </section>
  );
}
