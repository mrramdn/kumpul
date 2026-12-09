"use client";

import { CalendarCheck, CalendarPlus, Flag, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { sendJson } from "@/lib/client-api";
import { DateTimeField } from "./date-time-field";
import { useDictionary } from "./dictionary-provider";
import { FormMessage } from "./field";
import { slotText } from "./plan-ui";
import { buttonClass, cardClass, inputClass } from "./ui";

type Props = {
  planId: string;
  status: "open" | "final";
  slots: { id: string; startsAt: Date; endsAt: Date }[];
  places: { id: string; name: string }[];
  /** Waktu terbaik menurut jawaban (null bila belum ada jawaban) dan tempat dengan suara terbanyak. */
  bestSlotId: string | null;
  bestPlaceId: string | null;
  eventId: string | null;
  slotCount: number;
};

const SLOT_LIMIT = 12;

/** Kartu pembuat rencana: tambah waktu, tetapkan atau buka kembali, terbitkan sebagai acara, ubah, hapus. */
export function PlanOwnerPanel(props: Props) {
  const { planId, status, slots, places, bestSlotId, bestPlaceId, eventId, slotCount } = props;
  const t = useDictionary();
  const router = useRouter();
  const open = status === "open";

  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<"slot" | "finalize" | "reopen" | "delete" | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [slotFormKey, setSlotFormKey] = useState(0);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [pickedSlot, setSlotId] = useState(bestSlotId ?? slots[0]?.id ?? "");
  const [pickedPlace, setPlaceId] = useState(bestPlaceId ?? "");
  // Waktu atau tempat yang dipilih bisa sudah dihapus; kembali ke pilihan bawaan.
  const slotId = slots.some((slot) => slot.id === pickedSlot) ? pickedSlot : (bestSlotId ?? slots[0]?.id ?? "");
  const placeId = places.some((place) => place.id === pickedPlace) ? pickedPlace : "";

  async function call(kind: NonNullable<typeof busy>, work: () => ReturnType<typeof sendJson>) {
    setBusy(kind);
    setMessage(null);
    setErrors({});
    const result = await work();
    if (result.ok) {
      setBusy(null);
      return result;
    }
    setBusy(null);
    setMessage(result.message);
    setErrors(result.fields);
    return null;
  }

  async function addSlot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const done = await call("slot", () =>
      sendJson(
        `/api/plans/${planId}/slots`,
        "POST",
        { startsAt: String(data.get("startsAt") ?? ""), endsAt: String(data.get("endsAt") ?? "") },
        t.error.network,
      ),
    );
    if (done) {
      setSlotFormKey((key) => key + 1);
      router.refresh();
    }
  }

  async function finalize(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const done = await call("finalize", () =>
      sendJson(`/api/plans/${planId}/finalize`, "POST", { slotId, placeId: placeId || null }, t.error.network),
    );
    if (done) router.refresh();
  }

  async function reopen() {
    const done = await call("reopen", () =>
      sendJson(`/api/plans/${planId}/finalize`, "DELETE", undefined, t.error.network),
    );
    if (done) router.refresh();
  }

  async function remove() {
    const done = await call("delete", () => sendJson(`/api/plans/${planId}`, "DELETE", undefined, t.error.network));
    if (done) {
      router.push("/rencana");
      router.refresh();
    }
  }

  const section = "mt-5 border-t border-border pt-5";
  const selectClass = `${inputClass} h-11 border-input px-4 text-sm`;

  return (
    <section className={`${cardClass} p-6`}>
      <h2 className="type-title">{t.plan.ownerTitle}</h2>
      <div className="mt-3">
        <FormMessage message={message} />
      </div>

      {open && (
        <form key={slotFormKey} onSubmit={addSlot} noValidate className="mt-4 space-y-4">
          <h3 className="type-ui">{t.plan.addSlotTitle}</h3>
          <DateTimeField label={t.fields.startsAt} name="startsAt" defaultValue="" error={errors.startsAt} />
          <DateTimeField label={t.fields.endsAt} name="endsAt" defaultValue="" error={errors.endsAt} />
          <button
            type="submit"
            disabled={busy !== null || slotCount >= SLOT_LIMIT}
            className={buttonClass("secondary", "small")}
          >
            <Plus aria-hidden className="size-4" />
            {busy === "slot" ? t.plan.addingSlot : t.plan.addSlot}
          </button>
        </form>
      )}

      {open ? (
        <form onSubmit={finalize} className={section}>
          <h3 className="type-ui">{t.plan.finalizeTitle}</h3>
          <p className="mt-1 type-small text-muted-foreground">{t.plan.finalizeHint}</p>
          <label className="mt-3 block">
            <span className="type-ui">{t.plan.finalizeSlot}</span>
            <select value={slotId} onChange={(event) => setSlotId(event.target.value)} className={selectClass}>
              {slots.map((slot) => (
                <option key={slot.id} value={slot.id}>
                  {slotText(slot.startsAt, slot.endsAt, t.locale)}
                  {slot.id === bestSlotId ? ` (${t.plan.bestMark})` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="mt-3 block">
            <span className="type-ui">{t.plan.finalizePlace}</span>
            <select value={placeId} onChange={(event) => setPlaceId(event.target.value)} className={selectClass}>
              <option value="">{t.plan.noPlace}</option>
              {places.map((place) => (
                <option key={place.id} value={place.id}>
                  {place.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            disabled={busy !== null || slots.length === 0}
            className={buttonClass("primary", "small", "mt-4")}
          >
            <Flag aria-hidden className="size-4" />
            {busy === "finalize" ? t.plan.finalizing : t.plan.finalize}
          </button>
        </form>
      ) : (
        <>
          <div className="mt-4">
            <h3 className="type-ui">{t.plan.publishTitle}</h3>
            <p className="mt-1 type-small text-muted-foreground">
              {eventId ? t.plan.publishedHint : t.plan.publishHint}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {eventId ? (
                <Link href={`/acara/${eventId}`} className={buttonClass("primary", "small")}>
                  <CalendarCheck aria-hidden className="size-4" />
                  {t.plan.openEvent}
                </Link>
              ) : (
                <Link href={`/acara/baru?rencana=${planId}`} className={buttonClass("primary", "small")}>
                  <CalendarPlus aria-hidden className="size-4" />
                  {t.plan.publish}
                </Link>
              )}
            </div>
          </div>
          <div className={section}>
            <h3 className="type-ui">{t.plan.reopenTitle}</h3>
            <p className="mt-1 type-small text-muted-foreground">{t.plan.reopenHint}</p>
            <button
              type="button"
              disabled={busy !== null}
              onClick={reopen}
              className={buttonClass("secondary", "small", "mt-3")}
            >
              <RotateCcw aria-hidden className="size-4" />
              {busy === "reopen" ? t.plan.reopening : t.plan.reopen}
            </button>
          </div>
        </>
      )}

      <div className={`${section} space-y-4`}>
        <Link href={`/rencana/${planId}/ubah`} className={buttonClass("ghost", "small", "-ml-3")}>
          <Pencil aria-hidden className="size-4" />
          {t.plan.edit}
        </Link>
        <div>
          <h3 className="type-ui">{t.plan.deleteTitle}</h3>
          <p className="mt-1 type-small text-muted-foreground">{t.plan.deleteText}</p>
          {confirmingDelete ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="type-small">{t.plan.deleteConfirm}</span>
              <button
                type="button"
                disabled={busy !== null}
                onClick={remove}
                className={buttonClass("destructive", "small")}
              >
                {busy === "delete" ? t.plan.deleting : t.plan.deleteYes}
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                className={buttonClass("ghost", "small")}
              >
                {t.plan.cancel}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              className={buttonClass("secondary", "small", "mt-3")}
            >
              <Trash2 aria-hidden className="size-4" />
              {t.plan.delete}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
