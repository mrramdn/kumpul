"use client";

import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { format } from "@/i18n/format";
import { sendJson } from "@/lib/client-api";
import { useDictionary } from "./dictionary-provider";
import { FormMessage } from "./field";
import { buttonClass } from "./ui";

/** Halaman konfirmasi dari QR: pemindaian hanya membuka halaman; kehadiran baru tercatat setelah tombol ditekan. */
export function ConfirmCheckIn({ eventId, ticket, name }: { eventId: string; ticket: string; name: string }) {
  const t = useDictionary();
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function confirm() {
    setPending(true);
    setMessage(null);
    const result = await sendJson(`/api/events/${eventId}/checkin`, "POST", { ticket }, t.error.network);
    setPending(false);
    if (result.ok) setDone(true);
    else setMessage(result.message);
  }

  return (
    <div className="mt-6 space-y-4">
      {done ? (
        <p role="status" className="flex items-start gap-2 rounded-lg bg-secondary px-4 py-3 type-small">
          <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
          {format(t.checkin.confirmDone, { name })}
        </p>
      ) : (
        <>
          <FormMessage message={message} />
          <button
            type="button"
            disabled={pending}
            onClick={confirm}
            className={buttonClass("primary", "large", "w-full sm:w-auto")}
          >
            {pending ? t.checkin.marking : t.checkin.mark}
          </button>
        </>
      )}
      <div>
        <Link href={`/acara/${eventId}/hadir`} className={buttonClass("secondary", "small")}>
          {t.checkin.toList}
        </Link>
      </div>
    </div>
  );
}
