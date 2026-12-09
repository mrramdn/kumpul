"use client";

import { Check, CircleHelp, X, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { format } from "@/i18n/format";
import { sendJson } from "@/lib/client-api";
import type { PlanAnswer, PlanSlot } from "@/lib/plans";
import { AttendeeAvatars } from "./attendee-avatars";
import { ConfirmRemoveButton } from "./confirm-remove-button";
import { useDictionary } from "./dictionary-provider";
import { FormMessage } from "./field";
import { Pill, slotParts, slotText } from "./plan-ui";

const ANSWERS: { value: PlanAnswer; icon: LucideIcon; selected: string }[] = [
  { value: "yes", icon: Check, selected: "border-success bg-success/15" },
  { value: "maybe", icon: CircleHelp, selected: "border-warning bg-warning/15" },
  { value: "no", icon: X, selected: "border-destructive bg-destructive/10" },
];

const AVATARS_SHOWN = 4;

type Person = { userId: string; name: string };

/**
 * Tabel waktu: satu baris per usulan waktu dengan jawaban akun ini (bisa, mungkin, tidak), batang hasil dan
 * siapa yang bisa. Di bawah md baris menjadi kartu. Jawaban disimpan saat dipilih: tampilan berubah dulu
 * (optimistis), lalu server memuat ulang datanya; bila gagal, pilihan dikembalikan dan pesan ditampilkan.
 */
export function AvailabilityTable({
  planId,
  slots,
  participants,
  myUserId,
  bestSlotId,
  finalSlotId,
  locked,
  canRemove,
}: {
  planId: string;
  slots: PlanSlot[];
  participants: Person[];
  myUserId: string;
  bestSlotId: string | null;
  finalSlotId: string | null;
  /** Rencana sudah ditetapkan: jawaban hanya dibaca. */
  locked: boolean;
  /** Pembuat rencana boleh menghapus waktu selama rencana terbuka. */
  canRemove: boolean;
}) {
  const t = useDictionary();
  const router = useRouter();
  const [overrides, setOverrides] = useState<Record<string, PlanAnswer>>({});
  const [message, setMessage] = useState<string | null>(null);
  // Data dari server yang baru menggantikan pilihan sementara.
  const [seen, setSeen] = useState(slots);
  if (seen !== slots) {
    setSeen(slots);
    setOverrides({});
  }

  const names = new Map(participants.map((person) => [person.userId, person.name]));
  const total = participants.length;

  async function answer(slotId: string, value: PlanAnswer) {
    setMessage(null);
    setOverrides((current) => ({ ...current, [slotId]: value }));
    const result = await sendJson(
      `/api/plans/${planId}/availability`,
      "PUT",
      { answers: [{ slotId, answer: value }] },
      t.error.network,
    );
    if (result.ok) {
      router.refresh();
      return;
    }
    setOverrides((current) => {
      const next = { ...current };
      delete next[slotId];
      return next;
    });
    setMessage(result.message);
  }

  return (
    <div className="@container">
      <FormMessage message={message} />
      <div
        aria-hidden
        className="mt-1 hidden gap-5 px-4 pb-2 type-caption text-muted-foreground @3xl:grid @3xl:grid-cols-[minmax(10rem,13rem)_auto_minmax(0,1fr)]"
      >
        <span>{t.plan.colTime}</span>
        <span className="w-[17.5rem]">{t.plan.colAnswer}</span>
        <span>{t.plan.colTally}</span>
      </div>
      <ul className="space-y-3 @3xl:space-y-0 @3xl:divide-y @3xl:divide-border @3xl:overflow-hidden @3xl:rounded-lg @3xl:border @3xl:border-border">
        {slots.map((slot) => {
          const mine = overrides[slot.id] ?? slot.myAnswer;
          const adjust = (value: PlanAnswer) =>
            slot[value] - (slot.myAnswer === value ? 1 : 0) + (mine === value ? 1 : 0);
          const counts = { yes: adjust("yes"), maybe: adjust("maybe"), no: adjust("no") };
          const none = Math.max(0, total - counts.yes - counts.maybe - counts.no);
          const parts = slotParts(slot.startsAt, slot.endsAt, t.locale);
          const label = slotText(slot.startsAt, slot.endsAt, t.locale);
          const isFinal = slot.id === finalSlotId;
          const yesNames = [
            ...slot.answers.filter((item) => item.answer === "yes" && item.userId !== myUserId),
            ...(mine === "yes" ? [{ userId: myUserId }] : []),
          ].map((item) => names.get(item.userId) ?? "?");
          const percent = (count: number) => (total === 0 ? 0 : (count / total) * 100);

          return (
            <li
              key={slot.id}
              className={`rounded-xl border border-border p-4 @3xl:rounded-none @3xl:border-0 ${isFinal ? "bg-secondary/60" : ""}`}
            >
              <div className="grid gap-4 @3xl:grid-cols-[minmax(10rem,13rem)_auto_minmax(0,1fr)] @3xl:items-center @3xl:gap-5">
                <div className="min-w-0">
                  <p className="type-ui">{parts.day}</p>
                  <p className="type-small text-muted-foreground">{parts.detail}</p>
                  {(isFinal || (!locked && slot.id === bestSlotId)) && (
                    <p className="mt-2">
                      {isFinal ? (
                        <Pill tone="primary">{t.plan.finalTime}</Pill>
                      ) : (
                        <Pill tone="success">{t.plan.bestTime}</Pill>
                      )}
                    </p>
                  )}
                </div>

                <div
                  role="group"
                  aria-label={format(t.plan.answerGroup, { time: label })}
                  className="grid w-full grid-cols-3 gap-1.5 @3xl:w-[17.5rem]"
                >
                  {ANSWERS.map(({ value, icon: Icon, selected }) => {
                    const active = mine === value;
                    const words = { yes: t.plan.answerYes, maybe: t.plan.answerMaybe, no: t.plan.answerNo };
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={active}
                        disabled={locked}
                        onClick={() => answer(slot.id, value)}
                        className={`inline-flex h-9 items-center justify-center gap-1 rounded-full border px-1 type-ui sm:gap-1.5 sm:px-2 transition-colors disabled:cursor-not-allowed ${
                          active
                            ? `${selected} text-foreground`
                            : "border-input bg-card text-foreground hover:bg-accent disabled:opacity-50 disabled:hover:bg-card"
                        }`}
                      >
                        <Icon aria-hidden className="size-3.5 shrink-0 sm:size-4" />
                        {words[value]}
                      </button>
                    );
                  })}
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-3">
                    <div
                      role="img"
                      aria-label={format(t.plan.tally, { ...counts, none })}
                      className="flex h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-secondary"
                    >
                      <span className="h-full bg-success" style={{ width: `${percent(counts.yes)}%` }} />
                      <span className="h-full bg-warning" style={{ width: `${percent(counts.maybe)}%` }} />
                      <span className="h-full bg-destructive/70" style={{ width: `${percent(counts.no)}%` }} />
                    </div>
                    {canRemove && !locked && (
                      <ConfirmRemoveButton
                        url={`/api/plans/${planId}/slots/${slot.id}`}
                        label={format(t.plan.removeSlot, { time: label })}
                        confirmText={t.plan.removeSlotConfirm}
                        confirmLabel={t.plan.removeYes}
                      />
                    )}
                  </div>
                  <div className="mt-2 flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <p className="type-small text-muted-foreground">{format(t.plan.tallyShort, counts)}</p>
                    {yesNames.length > 0 ? (
                      <>
                        <AttendeeAvatars names={yesNames.slice(0, AVATARS_SHOWN)} total={yesNames.length} />
                        <span className="sr-only">{format(t.plan.whoCan, { names: yesNames.join(", ") })}</span>
                      </>
                    ) : (
                      <span className="type-caption text-muted-foreground">{t.plan.nobodyCan}</span>
                    )}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
