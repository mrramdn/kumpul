"use client";

import { LogOut, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/lib/client-api";
import { useDictionary } from "./dictionary-provider";
import { FormMessage } from "./field";
import { buttonClass } from "./ui";

/** Tombol "Gabung" untuk akun yang membuka tautan rencana tetapi belum menjadi peserta. */
export function JoinPlan({ planId }: { planId: string }) {
  const t = useDictionary();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function join() {
    setPending(true);
    setMessage(null);
    const result = await sendJson(`/api/plans/${planId}/participants`, "POST", undefined, t.error.network);
    if (result.ok) {
      router.refresh();
      return;
    }
    setPending(false);
    setMessage(result.message);
  }

  return (
    <div className="space-y-3">
      <FormMessage message={message} />
      <button type="button" onClick={join} disabled={pending} className={buttonClass("primary")}>
        <UserPlus aria-hidden className="size-4" />
        {pending ? t.plan.joining : t.plan.join}
      </button>
    </div>
  );
}

/** Peserta (bukan pembuat) keluar dari rencana; jawaban dan pilihannya ikut terhapus. */
export function LeavePlan({ planId, userId }: { planId: string; userId: string }) {
  const t = useDictionary();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function leave() {
    setPending(true);
    setMessage(null);
    const result = await sendJson(`/api/plans/${planId}/participants/${userId}`, "DELETE", undefined, t.error.network);
    if (result.ok) {
      router.push("/rencana");
      router.refresh();
      return;
    }
    setPending(false);
    setConfirming(false);
    setMessage(result.message);
  }

  return (
    <div className="mt-4 space-y-3">
      <FormMessage message={message} />
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="type-small">{t.plan.leaveConfirm}</span>
          <button type="button" disabled={pending} onClick={leave} className={buttonClass("destructive", "small")}>
            {pending ? t.plan.leaving : t.plan.leaveYes}
          </button>
          <button type="button" onClick={() => setConfirming(false)} className={buttonClass("ghost", "small")}>
            {t.plan.cancel}
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className={buttonClass("secondary", "small")}>
          <LogOut aria-hidden className="size-4" />
          {t.plan.leave}
        </button>
      )}
    </div>
  );
}
