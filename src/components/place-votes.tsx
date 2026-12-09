"use client";

import { Check, MapPin, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { format } from "@/i18n/format";
import { sendJson } from "@/lib/client-api";
import type { PlanPlace } from "@/lib/plans";
import { AttendeeAvatars } from "./attendee-avatars";
import { ConfirmRemoveButton } from "./confirm-remove-button";
import { useDictionary } from "./dictionary-provider";
import { FormMessage, TextField } from "./field";
import { Pill, plural } from "./plan-ui";
import { buttonClass } from "./ui";

const AVATARS_SHOWN = 4;

/**
 * Tempat usulan dengan pilihan (approval voting: boleh memilih lebih dari satu) dan formulir untuk mengusulkan
 * tempat baru. Pilihan tersimpan saat diubah: tampilan berubah dulu, lalu server memuat ulang datanya.
 */
export function PlaceVotes({
  planId,
  places,
  participants,
  myUserId,
  finalPlaceId,
  locked,
}: {
  planId: string;
  places: PlanPlace[];
  participants: { userId: string; name: string }[];
  myUserId: string;
  finalPlaceId: string | null;
  /** Rencana sudah ditetapkan: pilihan dan usulan dikunci. */
  locked: boolean;
}) {
  const t = useDictionary();
  const router = useRouter();
  const [pendingVotes, setPendingVotes] = useState<string[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [seen, setSeen] = useState(places);
  if (seen !== places) {
    setSeen(places);
    setPendingVotes(null);
  }

  const [formKey, setFormKey] = useState(0);
  const [suggesting, setSuggesting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [suggestMessage, setSuggestMessage] = useState<string | null>(null);

  const names = new Map(participants.map((person) => [person.userId, person.name]));
  const chosen = pendingVotes ?? places.filter((place) => place.myVote).map((place) => place.id);
  const counts = places.map((place) => place.votes - (place.myVote ? 1 : 0) + (chosen.includes(place.id) ? 1 : 0));
  const top = Math.max(0, ...counts);

  async function toggle(placeId: string) {
    setMessage(null);
    const next = chosen.includes(placeId) ? chosen.filter((id) => id !== placeId) : [...chosen, placeId];
    setPendingVotes(next);
    const result = await sendJson(`/api/plans/${planId}/votes`, "PUT", { placeIds: next }, t.error.network);
    if (result.ok) {
      router.refresh();
      return;
    }
    setPendingVotes(null);
    setMessage(result.message);
  }

  async function suggest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setSuggesting(true);
    setErrors({});
    setSuggestMessage(null);
    const result = await sendJson(
      `/api/plans/${planId}/places`,
      "POST",
      { name: String(data.get("name") ?? ""), detail: String(data.get("detail") ?? "") },
      t.error.network,
    );
    setSuggesting(false);
    if (result.ok) {
      setFormKey((key) => key + 1);
      router.refresh();
      return;
    }
    setErrors(result.fields);
    setSuggestMessage(result.message);
  }

  return (
    <div>
      <FormMessage message={message} />
      {places.length === 0 ? (
        <p className="rounded-lg bg-secondary px-4 py-3 type-small text-muted-foreground">{t.plan.placesEmpty}</p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
          {places.map((place, index) => {
            const picked = chosen.includes(place.id);
            const isFinal = place.id === finalPlaceId;
            const voters = [...place.voters.filter((userId) => userId !== myUserId), ...(picked ? [myUserId] : [])].map(
              (userId) => names.get(userId) ?? "?",
            );
            return (
              <li
                key={place.id}
                className={`flex flex-wrap items-center gap-x-4 gap-y-3 p-4 ${isFinal ? "bg-secondary/60" : ""}`}
              >
                <span
                  aria-hidden
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary"
                >
                  <MapPin className="size-4" />
                </span>
                <div className="min-w-0 flex-1 basis-40">
                  <p className="flex flex-wrap items-center gap-2 type-ui break-words">
                    {place.name}
                    {isFinal ? (
                      <Pill tone="primary">{t.plan.finalPlace}</Pill>
                    ) : (
                      !locked && top > 0 && counts[index] === top && <Pill tone="success">{t.plan.mostVoted}</Pill>
                    )}
                  </p>
                  {place.detail && <p className="type-small text-muted-foreground break-words">{place.detail}</p>}
                  <p className="mt-0.5 type-caption text-muted-foreground">
                    {place.createdByName
                      ? format(t.plan.suggestedBy, { name: place.createdByName })
                      : t.plan.suggestedByUnknown}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <div className="flex flex-col items-end gap-1.5">
                    <span className="type-small text-muted-foreground">
                      {plural(t.plan.votesOne, t.plan.votes, counts[index])}
                    </span>
                    {voters.length > 0 && (
                      <>
                        <AttendeeAvatars names={voters.slice(0, AVATARS_SHOWN)} total={voters.length} />
                        <span className="sr-only">{voters.join(", ")}</span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-pressed={picked}
                    aria-label={format(t.plan.voteLabel, { name: place.name })}
                    disabled={locked}
                    onClick={() => toggle(place.id)}
                    className={`inline-flex h-9 min-w-28 items-center justify-center gap-1.5 rounded-full border px-3 type-ui transition-colors disabled:cursor-not-allowed ${
                      picked
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-input bg-card text-foreground hover:bg-accent disabled:opacity-50 disabled:hover:bg-card"
                    }`}
                  >
                    {picked ? <Check aria-hidden className="size-4" /> : <Plus aria-hidden className="size-4" />}
                    {picked ? t.plan.voted : t.plan.vote}
                  </button>
                  {place.canRemove && !locked && (
                    <ConfirmRemoveButton
                      url={`/api/plans/${planId}/places/${place.id}`}
                      label={format(t.plan.removePlace, { name: place.name })}
                      confirmText={t.plan.removePlaceConfirm}
                      confirmLabel={t.plan.removeYes}
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!locked && (
        <form
          key={formKey}
          onSubmit={suggest}
          noValidate
          className="mt-5 grid gap-4 border-t border-border pt-5 sm:grid-cols-2"
        >
          <h3 className="type-ui sm:col-span-2">{t.plan.suggestTitle}</h3>
          <TextField
            label={t.fields.placeName}
            name="name"
            placeholder={t.plan.placeNamePlaceholder}
            maxLength={120}
            disabled={suggesting}
            error={errors.name}
          />
          <TextField
            label={t.fields.placeDetail}
            name="detail"
            placeholder={t.plan.placeDetailPlaceholder}
            maxLength={240}
            disabled={suggesting}
            error={errors.detail}
          />
          <div className="space-y-3 sm:col-span-2">
            <FormMessage message={suggestMessage} />
            <button type="submit" disabled={suggesting} className={buttonClass("secondary", "small")}>
              <Plus aria-hidden className="size-4" />
              {suggesting ? t.plan.suggesting : t.plan.suggest}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
