"use client";

import { LoaderCircle, Sparkles, Undo2 } from "lucide-react";
import { useRef, useState } from "react";
import { sendJson } from "@/lib/client-api";
import { useDictionary } from "./dictionary-provider";
import { FormMessage } from "./field";
import { buttonClass } from "./ui";

type Field = HTMLInputElement | HTMLTextAreaElement;

/**
 * "Tulis draf dengan AI" di bawah kolom deskripsi. Membaca judul dan deskripsi dari form tempatnya berada
 * (isian form tidak dikendalikan React, jadi dibaca lewat nama), mengirim judul dan teks kasar ke /api/ai/draft,
 * lalu mengisi kolom deskripsi dengan drafnya. Teks sebelumnya disimpan supaya bisa dikembalikan.
 * Hanya dirender oleh form bila fitur AI aktif.
 */
export function AiDraftButton({ kind }: { kind: "event" | "plan" }) {
  const t = useDictionary();
  const button = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [previous, setPrevious] = useState<string | null>(null);

  function field(name: string): Field | null {
    const element = button.current?.form?.elements.namedItem(name);
    return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? element : null;
  }

  async function write() {
    const title = field("title");
    const description = field("description");
    if (!title || !description) return;
    if (title.value.trim().length < 3) {
      setMessage(t.draft.needTitle);
      title.focus();
      return;
    }
    setPending(true);
    setMessage(null);
    const result = await sendJson<{ description: string }>(
      "/api/ai/draft",
      "POST",
      // Teks yang sudah ditulis dipakai sebagai poin; drafnya menggantikannya.
      { kind, title: title.value.trim(), points: description.value.trim().slice(0, 1000) },
      t.error.network,
    );
    setPending(false);
    if (!result.ok) {
      setMessage(result.message);
      return;
    }
    // Yang disimpan teks asli sebelum draf pertama, supaya beberapa kali menulis draf tetap bisa dibatalkan.
    const before = description.value;
    setPrevious((kept) => kept ?? before);
    description.value = result.data.description;
    description.focus();
  }

  function restore() {
    const description = field("description");
    if (description && previous !== null) description.value = previous;
    setPrevious(null);
    setMessage(null);
  }

  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          ref={button}
          type="button"
          disabled={pending}
          aria-busy={pending}
          onClick={write}
          className={buttonClass("secondary", "small")}
        >
          {pending ? (
            <LoaderCircle aria-hidden className="size-4 animate-spin" />
          ) : (
            <Sparkles aria-hidden className="size-4" />
          )}
          {pending ? t.draft.writing : t.draft.button}
        </button>
        {previous !== null && (
          <>
            <span role="status" className="type-small text-muted-foreground">
              {t.draft.caption}
            </span>
            <button type="button" onClick={restore} className={buttonClass("ghost", "small")}>
              <Undo2 aria-hidden className="size-4" />
              {t.draft.restore}
            </button>
          </>
        )}
      </div>
      <p className="mt-2 type-caption text-muted-foreground">{t.draft.privacy}</p>
      {message && (
        <div className="mt-3">
          <FormMessage message={message} />
        </div>
      )}
    </div>
  );
}
