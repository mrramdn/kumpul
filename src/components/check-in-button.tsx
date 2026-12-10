"use client";

import { Check, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { format } from "@/i18n/format";
import { sendJson } from "@/lib/client-api";
import { useDictionary } from "./dictionary-provider";
import { buttonClass } from "./ui";

/** Satu baris di daftar hadir: mengetuk "Catat hadir" mencatat, "Batalkan" mencabut catatan yang salah ketuk. */
export function CheckInButton({
  eventId,
  registrationId,
  name,
  checkedIn,
}: {
  eventId: string;
  registrationId: string;
  name: string;
  checkedIn: boolean;
}) {
  const t = useDictionary();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setPending(true);
    setError(null);
    const result = checkedIn
      ? await sendJson(`/api/events/${eventId}/checkin/${registrationId}`, "DELETE", undefined, t.error.network)
      : await sendJson(`/api/events/${eventId}/checkin`, "POST", { registrationId }, t.error.network);
    setPending(false);
    if (result.ok) router.refresh();
    else setError(result.message);
  }

  return (
    <span className="flex shrink-0 flex-col items-end gap-1">
      <button
        type="button"
        disabled={pending}
        aria-label={format(checkedIn ? t.checkin.undoLabel : t.checkin.markLabel, { name })}
        onClick={toggle}
        className={buttonClass(checkedIn ? "ghost" : "primary", "compact")}
      >
        {checkedIn ? <Undo2 aria-hidden className="size-4" /> : <Check aria-hidden className="size-4" />}
        {pending ? t.checkin.marking : checkedIn ? t.checkin.undo : t.checkin.mark}
      </button>
      {error && (
        <span role="alert" className="type-caption text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}
