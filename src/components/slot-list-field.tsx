"use client";

import { Plus, X } from "lucide-react";
import { useRef, useState } from "react";
import { format } from "@/i18n/format";
import { DateTimeField } from "./date-time-field";
import { useDictionary } from "./dictionary-provider";
import { buttonClass, iconButtonClass } from "./ui";

export const MAX_SLOTS = 12;

/**
 * Daftar usulan waktu: setiap baris adalah sepasang DateTimeField (mulai, selesai). Nilainya ikut form
 * lewat input tersembunyi bernama slotStart dan slotEnd; urutannya mengikuti urutan baris.
 * errors memakai kunci seperti dari server: "slots" untuk seluruh daftar, "slots.0.endsAt" untuk satu isian.
 */
export function SlotListField({
  errors = {},
  defaults = [{ startsAt: "", endsAt: "" }],
}: {
  errors?: Record<string, string>;
  defaults?: { startsAt: string; endsAt: string }[];
}) {
  const t = useDictionary();
  const nextKey = useRef(defaults.length);
  const [rows, setRows] = useState(() => defaults.map((row, index) => ({ key: index, ...row })));

  return (
    <fieldset className="min-w-0">
      <legend className="type-title">{t.plan.slotsTitle}</legend>
      <p className="mt-1 type-small text-muted-foreground">{t.plan.slotsHint}</p>

      <ul className="mt-4 space-y-3">
        {rows.map((row, index) => (
          <li key={row.key} className="rounded-xl border border-border p-4">
            <div className="flex items-center justify-between gap-3">
              <span className="type-ui">{format(t.plan.slotNumber, { number: index + 1 })}</span>
              {rows.length > 1 && (
                <button
                  type="button"
                  aria-label={format(t.plan.removeSlotRow, { number: index + 1 })}
                  title={format(t.plan.removeSlotRow, { number: index + 1 })}
                  onClick={() => setRows(rows.filter((item) => item.key !== row.key))}
                  className={iconButtonClass}
                >
                  <X aria-hidden className="size-4" />
                </button>
              )}
            </div>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <DateTimeField
                label={t.fields.startsAt}
                name="slotStart"
                defaultValue={row.startsAt}
                error={errors[`slots.${index}.startsAt`]}
              />
              <DateTimeField
                label={t.fields.endsAt}
                name="slotEnd"
                defaultValue={row.endsAt}
                error={errors[`slots.${index}.endsAt`]}
              />
            </div>
          </li>
        ))}
      </ul>

      {errors.slots && (
        <p role="alert" className="mt-3 type-small text-destructive">
          {errors.slots}
        </p>
      )}

      <button
        type="button"
        disabled={rows.length >= MAX_SLOTS}
        onClick={() => setRows([...rows, { key: nextKey.current++, startsAt: "", endsAt: "" }])}
        className={buttonClass("secondary", "small", "mt-3")}
      >
        <Plus aria-hidden className="size-4" />
        {t.plan.addSlot}
      </button>
    </fieldset>
  );
}
