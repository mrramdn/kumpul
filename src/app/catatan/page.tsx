import { CalendarDays, Lock, NotebookPen, Plus, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getDictionary, type Dictionary } from "@/i18n";
import { NoteEditor } from "@/components/note-editor";
import { buttonClass, cardClass, pageClass } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { isUuid } from "@/lib/http";
import { getNote, listNotes } from "@/lib/notes";
import { dayKey, formatClock, formatDayMonth } from "@/lib/time";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.notes.title };
}

function firstLine(body: string) {
  return body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
}

function formatUpdatedAt(date: Date, now: Date, t: Dictionary) {
  const clock = `${formatClock(date, t.locale)} WIB`;
  if (dayKey(date) === dayKey(now)) return `${t.time.today}, ${clock}`;
  return `${formatDayMonth(date, t.locale)}, ${clock}`;
}

export default async function NotesPage({ searchParams }: PageProps<"/catatan">) {
  const [t, user, query] = await Promise.all([getDictionary(), getCurrentUser(), searchParams]);
  if (!user) {
    const open = typeof query.buka === "string" ? `?buka=${encodeURIComponent(query.buka)}` : "";
    redirect(`/masuk?lanjut=${encodeURIComponent(`/catatan${open}`)}`);
  }

  const openParam = typeof query.buka === "string" ? query.buka.trim() : "";
  const [notes, selectedNote] = await Promise.all([
    listNotes(user.id),
    openParam && isUuid(openParam)
      ? getNote(user.id, openParam.toLowerCase()).catch(() => null)
      : Promise.resolve(null),
  ]);

  const now = new Date();
  const missingNote = openParam !== "" && selectedNote === null;
  const editableNote = selectedNote
    ? {
        id: selectedNote.id,
        title: selectedNote.title,
        body: selectedNote.body,
        eventId: selectedNote.eventId,
        eventTitle: selectedNote.eventTitle,
        updatedLabel: formatUpdatedAt(selectedNote.updatedAt, now, t),
      }
    : null;

  return (
    <div className={pageClass}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
          <h1 className="type-h1">{t.notes.title}</h1>
          <p className="mt-1 flex items-start gap-2 type-small text-muted-foreground">
            <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>{t.notes.subtitle}</span>
          </p>
        </div>
        <Link href="/catatan" className={buttonClass("primary", "small")}>
          <Plus aria-hidden className="size-4" />
          {t.notes.newNote}
        </Link>
      </div>

      {/* lg ke atas: daftar di kiri (1/3) dan editor di kanan (2/3); di bawah lg bertumpuk. */}
      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:items-start">
        <section className={`${cardClass} p-4 sm:p-5`}>
          <h2 className="px-2 pb-3 type-title">
            {t.notes.listTitle} <span className="type-small text-muted-foreground">({notes.length})</span>
          </h2>

          {notes.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
              <NotebookPen aria-hidden className="size-6 text-muted-foreground" />
              <p className="type-ui">{t.notes.emptyTitle}</p>
              <p className="type-small text-muted-foreground">{t.notes.emptyHint}</p>
            </div>
          ) : (
            <ul className="space-y-1.5">
              {notes.map((note) => {
                const active = selectedNote?.id === note.id;
                const preview = firstLine(note.body);
                return (
                  <li key={note.id}>
                    <Link
                      href={`/catatan?buka=${note.id}`}
                      aria-current={active ? "page" : undefined}
                      className={`block rounded-xl border p-3.5 transition-colors ${
                        active ? "border-input bg-secondary" : "border-transparent hover:bg-accent/60"
                      }`}
                    >
                      <p className="truncate type-ui">{note.title}</p>
                      <p className="mt-1 truncate type-small text-muted-foreground">{preview ?? t.notes.emptyBody}</p>
                      {note.eventTitle && (
                        <p className="mt-2 flex items-center gap-1.5 type-caption text-muted-foreground">
                          <CalendarDays aria-hidden className="size-3.5 shrink-0" />
                          <span className="truncate">{note.eventTitle}</span>
                        </p>
                      )}
                      {note.planTitle && (
                        <p className="mt-2 flex items-center gap-1.5 type-caption text-muted-foreground">
                          <Users aria-hidden className="size-3.5 shrink-0" />
                          <span className="truncate">{note.planTitle}</span>
                        </p>
                      )}
                      <p className="mt-1.5 type-caption text-muted-foreground">
                        {formatUpdatedAt(note.updatedAt, now, t)}
                      </p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <NoteEditor
          key={editableNote?.id ?? (missingNote ? `missing-${openParam}` : "new")}
          note={editableNote}
          notice={missingNote ? t.notes.notFound : null}
        />
      </div>
    </div>
  );
}
