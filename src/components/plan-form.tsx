"use client";

import { Plus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { format } from "@/i18n/format";
import { sendJson } from "@/lib/client-api";
import { AiDraftButton } from "./ai-draft-button";
import { useDictionary } from "./dictionary-provider";
import { FormMessage, TextArea, TextField } from "./field";
import { MAX_SLOTS, SlotListField } from "./slot-list-field";
import { buttonClass, cardClass, iconButtonClass } from "./ui";

type PlaceRow = { key: number; name: string; detail: string };

/**
 * Form buat rencana (tanpa planId) dan ubah rencana (dengan planId). Saat membuat, form memuat waktu dan tempat
 * awal; saat mengubah, hanya judul dan deskripsi (waktu dan tempat diatur di halaman rencana). Validasi di server.
 */
export function PlanForm({
  planId,
  defaults = {},
  aiEnabled = false,
}: {
  planId?: string;
  defaults?: { title?: string; description?: string };
  aiEnabled?: boolean;
}) {
  const t = useDictionary();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const nextKey = useRef(0);
  const [places, setPlaces] = useState<PlaceRow[]>([]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "");
    const all = (name: string) => data.getAll(name).map(String);

    let body: Record<string, unknown> = { title: text("title"), description: text("description") };
    if (!planId) {
      const starts = all("slotStart");
      const ends = all("slotEnd");
      const names = all("placeName");
      const details = all("placeDetail");
      body = {
        ...body,
        slots: starts.map((startsAt, index) => ({ startsAt, endsAt: ends[index] ?? "" })),
        places: names.map((name, index) => ({ name, detail: details[index] ?? "" })),
      };
    }

    setPending(true);
    setErrors({});
    setMessage(null);
    const result = await sendJson<{ id: string }>(
      planId ? `/api/plans/${planId}` : "/api/plans",
      planId ? "PUT" : "POST",
      body,
      t.error.network,
    );
    if (result.ok) {
      router.push(`/rencana/${result.data.id}`);
      router.refresh();
      return;
    }
    setPending(false);
    setErrors(result.fields);
    setMessage(result.message);
  }

  return (
    <form onSubmit={submit} noValidate className={`${cardClass} grid gap-6 p-6 sm:p-7`}>
      <TextField
        label={t.fields.title}
        name="title"
        defaultValue={defaults.title ?? ""}
        placeholder={t.plan.titlePlaceholder}
        required
        maxLength={120}
        error={errors.title}
      />
      <TextArea
        label={t.fields.description}
        name="description"
        defaultValue={defaults.description ?? ""}
        placeholder={t.plan.descriptionPlaceholder}
        rows={4}
        maxLength={2000}
        hint={t.plan.descriptionHint}
        error={errors.description}
      />
      {aiEnabled && <AiDraftButton kind="plan" />}

      {!planId && (
        <>
          <SlotListField errors={errors} />

          <fieldset className="min-w-0">
            <legend className="type-title">{t.plan.placesTitle}</legend>
            <p className="mt-1 type-small text-muted-foreground">{t.plan.placesHint}</p>
            {places.length > 0 && (
              <ul className="mt-4 space-y-3">
                {places.map((place, index) => (
                  <li key={place.key} className="rounded-xl border border-border p-4">
                    <div className="flex items-center justify-between gap-3">
                      <span className="type-ui">{format(t.plan.placeNumber, { number: index + 1 })}</span>
                      <button
                        type="button"
                        aria-label={format(t.plan.removePlaceRow, { number: index + 1 })}
                        title={format(t.plan.removePlaceRow, { number: index + 1 })}
                        onClick={() => setPlaces(places.filter((item) => item.key !== place.key))}
                        className={iconButtonClass}
                      >
                        <X aria-hidden className="size-4" />
                      </button>
                    </div>
                    <div className="mt-3 grid gap-4 sm:grid-cols-2">
                      <TextField
                        label={t.fields.placeName}
                        name="placeName"
                        placeholder={t.plan.placeNamePlaceholder}
                        maxLength={120}
                        error={errors[`places.${index}.name`]}
                      />
                      <TextField
                        label={t.fields.placeDetail}
                        name="placeDetail"
                        placeholder={t.plan.placeDetailPlaceholder}
                        maxLength={240}
                        error={errors[`places.${index}.detail`]}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {errors.places && (
              <p role="alert" className="mt-3 type-small text-destructive">
                {errors.places}
              </p>
            )}
            <button
              type="button"
              disabled={places.length >= MAX_SLOTS}
              onClick={() => setPlaces([...places, { key: nextKey.current++, name: "", detail: "" }])}
              className={buttonClass("secondary", "small", "mt-3")}
            >
              <Plus aria-hidden className="size-4" />
              {t.plan.addPlace}
            </button>
          </fieldset>
        </>
      )}

      <FormMessage message={message} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={buttonClass("primary")}>
          {pending ? t.plan.saving : planId ? t.plan.save : t.plan.create}
        </button>
        <Link href={planId ? `/rencana/${planId}` : "/rencana"} className={buttonClass("ghost")}>
          {t.plan.cancel}
        </Link>
      </div>
    </form>
  );
}
