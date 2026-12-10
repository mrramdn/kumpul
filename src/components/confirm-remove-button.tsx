"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/lib/client-api";
import { useDictionary } from "./dictionary-provider";
import { buttonClass, iconButtonClass } from "./ui";

/**
 * Tombol X untuk menghapus satu bagian rencana (waktu, tempat, peserta) lewat DELETE.
 * Klik pertama meminta konfirmasi, klik kedua menghapus; halaman lalu dimuat ulang.
 */
export function ConfirmRemoveButton({
  url,
  label,
  confirmText,
  confirmLabel,
}: {
  url: string;
  label: string;
  confirmText: string;
  confirmLabel: string;
}) {
  const t = useDictionary();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setPending(true);
    const result = await sendJson(url, "DELETE", undefined, t.error.network);
    setPending(false);
    if (result.ok) {
      router.refresh();
      return;
    }
    setError(result.message);
    setConfirming(false);
  }

  if (confirming) {
    return (
      <span className="flex flex-wrap items-center justify-end gap-1">
        <span className="type-small text-muted-foreground">{confirmText}</span>
        <button type="button" disabled={pending} onClick={remove} className={buttonClass("destructive", "compact")}>
          {confirmLabel}
        </button>
        <button type="button" onClick={() => setConfirming(false)} className={buttonClass("ghost", "compact")}>
          {t.plan.cancel}
        </button>
      </span>
    );
  }

  return (
    <span className="flex shrink-0 items-center gap-2">
      {error && (
        <span role="alert" className="type-caption text-destructive">
          {error}
        </span>
      )}
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={() => {
          setError(null);
          setConfirming(true);
        }}
        className={iconButtonClass}
      >
        <X aria-hidden className="size-4" />
      </button>
    </span>
  );
}
