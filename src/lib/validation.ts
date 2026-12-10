import { z } from "zod";
import type { Dictionary } from "@/i18n";
import { format } from "@/i18n/format";
import { parseDateTime } from "./time";

// Aturan input dicek di server (di sini) dan di database (CHECK constraint di db/init/01_schema.sql).
// Form di browser hanya menampilkan pesan dari server, jadi aturannya cukup ditulis di satu tempat.
// Skema dibuat per bahasa supaya pesan errornya ikut bahasa pengguna.

function text(t: Dictionary, label: string, min: number, max: number) {
  const v = t.validation;
  return z
    .string({ error: format(v.required, { label }) })
    .trim()
    .min(1, format(v.required, { label }))
    .min(min, format(v.min, { label, min }))
    .max(max, format(v.max, { label, max }));
}

function email(t: Dictionary) {
  const label = t.fields.email;
  return z
    .string({ error: format(t.validation.required, { label }) })
    .trim()
    .toLowerCase()
    .min(1, format(t.validation.required, { label }))
    .max(160, format(t.validation.max, { label, max: 160 }))
    .pipe(z.email(t.validation.email));
}

function dateTime(t: Dictionary, label: string) {
  const v = t.validation;
  return z.string({ error: format(v.required, { label }) }).transform((value, context) => {
    if (value.trim() === "") {
      context.addIssue({ code: "custom", message: format(v.required, { label }) });
      return z.NEVER;
    }
    const date = parseDateTime(value.trim());
    if (!date) {
      context.addIssue({ code: "custom", message: format(v.dateTime, { label }) });
      return z.NEVER;
    }
    return date;
  });
}

export function eventSchema(t: Dictionary) {
  const { fields: f, validation: v } = t;
  return z
    .object({
      title: text(t, f.title, 3, 120),
      host: text(t, f.host, 2, 80),
      description: z
        .string({ error: format(v.text, { label: f.description }) })
        .trim()
        .max(2000, format(v.max, { label: f.description, max: 2000 }))
        .default(""),
      location: text(t, f.location, 2, 160),
      startsAt: dateTime(t, f.startsAt),
      endsAt: dateTime(t, f.endsAt),
      capacity: z
        .number({ error: v.capacityNumber })
        .int(v.capacityInteger)
        .min(1, v.capacityRange)
        .max(10000, v.capacityRange)
        .nullable()
        .default(null),
    })
    .refine((event) => event.endsAt > event.startsAt, { path: ["endsAt"], message: v.endAfterStart });
}

/** Hanya untuk POST /api/events: rencana asal bila acara diterbitkan dari rencana ("Terbitkan sebagai acara"). */
export function eventFromPlanSchema(t: Dictionary) {
  return z.object({ planId: uuid(t, t.fields.planId).optional() });
}

export function registerSchema(t: Dictionary) {
  const label = t.fields.password;
  return z.object({
    name: text(t, t.fields.name, 2, 80),
    email: email(t),
    // Tidak di-trim: spasi di awal atau akhir dianggap bagian dari password.
    password: z
      .string({ error: format(t.validation.required, { label }) })
      .min(1, format(t.validation.required, { label }))
      .min(8, format(t.validation.min, { label, min: 8 }))
      .max(200, format(t.validation.max, { label, max: 200 })),
  });
}

export function loginSchema(t: Dictionary) {
  const label = t.fields.password;
  return z.object({
    email: email(t),
    password: z
      .string({ error: format(t.validation.required, { label }) })
      .min(1, format(t.validation.required, { label }))
      .max(200, format(t.validation.max, { label, max: 200 })),
  });
}

export function noteSchema(t: Dictionary) {
  const { fields: f, validation: v } = t;
  return z
    .object({
      title: text(t, f.title, 1, 120),
      body: z
        .string({ error: format(v.text, { label: f.noteBody }) })
        .max(4000, format(v.max, { label: f.noteBody, max: 4000 }))
        .default(""),
      eventId: uuid(t, f.eventId).nullable().default(null),
      // Tidak dikirim = tautan rencana yang ada dibiarkan (klien lama hanya mengirim eventId).
      planId: uuid(t, f.planId).nullable().optional(),
    })
    .refine((note) => note.eventId === null || !note.planId, { path: ["planId"], message: v.singleLink });
}

function uuid(t: Dictionary, label: string) {
  const v = t.validation;
  return z
    .string({ error: format(v.text, { label }) })
    .trim()
    .toLowerCase()
    .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, format(v.id, { label }));
}

function slot(t: Dictionary) {
  return z
    .object({ startsAt: dateTime(t, t.fields.startsAt), endsAt: dateTime(t, t.fields.endsAt) })
    .refine((value) => value.endsAt > value.startsAt, { path: ["endsAt"], message: t.validation.endAfterStart });
}

function place(t: Dictionary) {
  const { fields: f, validation: v } = t;
  return z.object({
    name: text(t, f.placeName, 2, 120),
    detail: z
      .string({ error: format(v.text, { label: f.placeDetail }) })
      .trim()
      .max(240, format(v.max, { label: f.placeDetail, max: 240 }))
      .default(""),
  });
}

function description(t: Dictionary) {
  const { fields: f, validation: v } = t;
  return z
    .string({ error: format(v.text, { label: f.description }) })
    .trim()
    .max(2000, format(v.max, { label: f.description, max: 2000 }))
    .default("");
}

/** Batas per rencana; database juga menolaknya (trigger plan_check_limit). */
export const PLAN_LIMIT = 12;

export function planSchema(t: Dictionary) {
  const { fields: f, validation: v } = t;
  return z.object({
    title: text(t, f.title, 3, 120),
    description: description(t),
    slots: z
      .array(slot(t), { error: format(v.list, { label: f.slots }) })
      .min(1, format(v.listMin, { label: f.slots, min: 1 }))
      .max(PLAN_LIMIT, format(v.listMax, { label: f.slots, max: PLAN_LIMIT })),
    places: z
      .array(place(t), { error: format(v.list, { label: f.places }) })
      .max(PLAN_LIMIT, format(v.listMax, { label: f.places, max: PLAN_LIMIT }))
      .default([]),
  });
}

export function planUpdateSchema(t: Dictionary) {
  return z.object({ title: text(t, t.fields.title, 3, 120), description: description(t) });
}

export function slotSchema(t: Dictionary) {
  return slot(t);
}

export function placeSchema(t: Dictionary) {
  return place(t);
}

export function availabilitySchema(t: Dictionary) {
  const { fields: f, validation: v } = t;
  return z.object({
    answers: z
      .array(
        z.object({
          slotId: uuid(t, f.slotId),
          answer: z.enum(["yes", "maybe", "no"], { error: v.answer }),
        }),
        { error: format(v.list, { label: f.answers }) },
      )
      .max(PLAN_LIMIT, format(v.listMax, { label: f.answers, max: PLAN_LIMIT })),
  });
}

export function votesSchema(t: Dictionary) {
  const { fields: f, validation: v } = t;
  return z.object({
    placeIds: z
      .array(uuid(t, f.placeId), { error: format(v.list, { label: f.places }) })
      .max(PLAN_LIMIT, format(v.listMax, { label: f.places, max: PLAN_LIMIT })),
  });
}

export function finalizeSchema(t: Dictionary) {
  return z.object({
    slotId: uuid(t, t.fields.slotId),
    placeId: uuid(t, t.fields.placeId).nullable().default(null),
  });
}

export function draftSchema(t: Dictionary) {
  const { fields: f, validation: v } = t;
  return z.object({
    kind: z.enum(["event", "plan"], { error: v.draftKind }),
    title: text(t, f.title, 3, 120),
    points: z
      .string({ error: format(v.text, { label: f.points }) })
      .trim()
      .max(1000, format(v.max, { label: f.points, max: 1000 }))
      .default(""),
  });
}

const TICKET = /^[0-9a-f]{32}$/;

/** Mencatat hadir: lewat id pendaftaran (ketuk nama) atau kode tiket (pindai QR), salah satu. */
export function checkInSchema(t: Dictionary) {
  const { fields: f, validation: v } = t;
  return z
    .object({
      registrationId: uuid(t, f.registrationId).optional(),
      ticket: z
        .string({ error: format(v.text, { label: f.ticket }) })
        .trim()
        .toLowerCase()
        .regex(TICKET, format(v.id, { label: f.ticket }))
        .optional(),
    })
    .refine((value) => (value.registrationId === undefined) !== (value.ticket === undefined), {
      path: ["registrationId"],
      message: v.checkInTarget,
    })
    .transform((value) =>
      value.ticket !== undefined ? { ticket: value.ticket } : { registrationId: value.registrationId! },
    );
}

export function searchQuerySchema(t: Dictionary) {
  return text(t, t.fields.searchQuery, 1, 200);
}

export type EventInput = z.infer<ReturnType<typeof eventSchema>>;
export type RegisterInput = z.infer<ReturnType<typeof registerSchema>>;
export type NoteInput = z.infer<ReturnType<typeof noteSchema>>;
export type PlanInput = z.infer<ReturnType<typeof planSchema>>;
export type PlanUpdateInput = z.infer<ReturnType<typeof planUpdateSchema>>;
export type SlotInput = z.infer<ReturnType<typeof slotSchema>>;
export type PlaceInput = z.infer<ReturnType<typeof placeSchema>>;
export type AvailabilityInput = z.infer<ReturnType<typeof availabilitySchema>>;
export type FinalizeInput = z.infer<ReturnType<typeof finalizeSchema>>;
export type DraftInput = z.infer<ReturnType<typeof draftSchema>>;
