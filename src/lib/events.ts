import type { PoolClient } from "pg";
import { query, transaction } from "./db";
import { ApiError } from "./http";
import { publishPlanEvent } from "./plans";
import type { EventInput } from "./validation";

// Semua query SQL untuk acara dan pendaftaran ada di file ini. Nilai dari pengguna selalu dikirim
// sebagai parameter ($1, $2, ...), tidak pernah digabung ke teks SQL, supaya aman dari SQL injection.
// Hak akses dicek di sini juga: hanya pemilik acara (atau admin) yang boleh mengubah atau menghapusnya.

/** Siapa yang melakukan perubahan: id akun dan apakah akun itu admin. */
export type Actor = { id: string; isAdmin: boolean };

export type Event = {
  id: string;
  ownerId: string;
  title: string;
  host: string;
  description: string;
  location: string;
  startsAt: Date;
  endsAt: Date;
  capacity: number | null;
  registeredCount: number;
  /** Nama tiga pendaftar pertama, untuk avatar di kartu acara. */
  firstAttendees: string[];
  createdAt: Date;
  updatedAt: Date;
};

export type Registration = {
  id: string;
  eventId: string;
  userId: string;
  name: string;
  email: string;
  createdAt: Date;
};

/** Orang di daftar tunggu satu acara. position = urutan antrean, mulai dari 1. */
export type WaitlistEntry = {
  id: string;
  eventId: string;
  userId: string;
  name: string;
  email: string;
  position: number;
  createdAt: Date;
};

/** Satu pendaftar beserta status kehadirannya (checkedInAt null = belum hadir). */
export type Attendance = {
  id: string;
  eventId: string;
  userId: string;
  name: string;
  email: string;
  createdAt: Date;
  checkedInAt: Date | null;
};

/** Hasil mendaftar: terdaftar, atau masuk daftar tunggu karena acaranya penuh. */
export type JoinResult =
  { status: "registered"; registration: Registration } | { status: "waitlisted"; entry: WaitlistEntry };

export type EventFilter = "upcoming" | "past" | "all";

type EventRow = {
  id: string;
  owner_id: string;
  title: string;
  host: string;
  description: string;
  location: string;
  starts_at: Date;
  ends_at: Date;
  capacity: number | null;
  registered_count: number;
  first_attendees: string[];
  created_at: Date;
  updated_at: Date;
};

type RegistrationRow = {
  id: string;
  event_id: string;
  user_id: string;
  name: string;
  email: string;
  created_at: Date;
};

const SELECT_EVENT = `
  SELECT e.id, e.owner_id, e.title, e.host, e.description, e.location, e.starts_at, e.ends_at, e.capacity,
         e.created_at, e.updated_at,
         (SELECT count(*) FROM registrations r WHERE r.event_id = e.id) AS registered_count,
         ARRAY(SELECT u.name FROM registrations r JOIN users u ON u.id = r.user_id
               WHERE r.event_id = e.id ORDER BY r.created_at, r.id LIMIT 3) AS first_attendees
  FROM events e`;

const SELECT_REGISTRATION = `
  SELECT r.id, r.event_id, r.user_id, u.name, u.email, r.created_at
  FROM registrations r
  JOIN users u ON u.id = r.user_id`;

function toEvent(row: EventRow): Event {
  return {
    id: row.id,
    ownerId: row.owner_id,
    title: row.title,
    host: row.host,
    description: row.description,
    location: row.location,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    capacity: row.capacity,
    registeredCount: row.registered_count,
    firstAttendees: row.first_attendees,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toRegistration(row: RegistrationRow): Registration {
  return {
    id: row.id,
    eventId: row.event_id,
    userId: row.user_id,
    name: row.name,
    email: row.email,
    createdAt: row.created_at,
  };
}

const eventNotFound = () => new ApiError(404, "EVENT_NOT_FOUND");

export async function listEvents(filter: EventFilter = "all") {
  // "Akan datang" termasuk acara yang sedang berlangsung (belum selesai).
  const where = { upcoming: "WHERE e.ends_at >= now()", past: "WHERE e.ends_at < now()", all: "" }[filter];
  const order = filter === "past" ? "e.starts_at DESC" : "e.starts_at ASC";
  const rows = await query<EventRow>(`${SELECT_EVENT} ${where} ORDER BY ${order}, e.id`);
  return rows.map(toEvent);
}

/** Acara yang dibuat akun ini. */
export async function listEventsOwnedBy(userId: string) {
  const rows = await query<EventRow>(`${SELECT_EVENT} WHERE e.owner_id = $1 ORDER BY e.starts_at DESC, e.id`, [userId]);
  return rows.map(toEvent);
}

/** Acara yang diikuti akun ini. */
export async function listEventsAttendedBy(userId: string) {
  const rows = await query<EventRow>(
    `${SELECT_EVENT}
     WHERE EXISTS (SELECT 1 FROM registrations r WHERE r.event_id = e.id AND r.user_id = $1)
     ORDER BY e.starts_at DESC, e.id`,
    [userId],
  );
  return rows.map(toEvent);
}

export async function getEvent(id: string) {
  const [row] = await query<EventRow>(`${SELECT_EVENT} WHERE e.id = $1`, [id]);
  return row ? toEvent(row) : null;
}

export async function eventExists(id: string) {
  const rows = await query("SELECT 1 FROM events WHERE id = $1", [id]);
  return rows.length > 0;
}

/**
 * Pengecekan awal sebelum body permintaan dibaca: akun lain langsung mendapat 403, bukan pesan validasi
 * yang membocorkan aturan isian. updateEvent tetap mengecek ulang di dalam transaksi.
 */
export async function assertCanManage(eventId: string, actor: Actor) {
  const [row] = await query<{ owner_id: string }>("SELECT owner_id FROM events WHERE id = $1", [eventId]);
  if (!row) throw eventNotFound();
  if (row.owner_id !== actor.id && !actor.isAdmin) throw new ApiError(403, "NOT_EVENT_OWNER");
}

const INSERT_EVENT = `
  INSERT INTO events (owner_id, title, host, description, location, starts_at, ends_at, capacity)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
  RETURNING id`;

/**
 * Membuat acara. Dengan fromPlanId, acara diterbitkan dari rencana milik akun ini dan dikaitkan ke rencana itu
 * dalam transaksi yang sama (lihat publishPlanEvent).
 */
export async function createEvent(ownerId: string, input: EventInput, fromPlanId?: string) {
  const values = [
    ownerId,
    input.title,
    input.host,
    input.description,
    input.location,
    input.startsAt,
    input.endsAt,
    input.capacity,
  ];
  const id = fromPlanId
    ? await publishPlanEvent(ownerId, fromPlanId, async (client) => {
        const { rows } = await client.query<{ id: string }>(INSERT_EVENT, values);
        return rows[0].id;
      })
    : (await query<{ id: string }>(INSERT_EVENT, values))[0].id;
  return (await getEvent(id))!;
}

async function countRegistrations(client: PoolClient, eventId: string) {
  const { rows } = await client.query<{ count: number }>("SELECT count(*) FROM registrations WHERE event_id = $1", [
    eventId,
  ]);
  return rows[0].count;
}

/**
 * Mengunci baris acara sampai transaksi selesai (FOR UPDATE), jadi jumlah pendaftar tidak bisa berubah
 * di tengah pengecekan kuota, lalu memastikan akun ini pemiliknya (atau admin).
 */
async function lockOwnedEvent(client: PoolClient, eventId: string, actor: Actor) {
  const { rows } = await client.query<{ owner_id: string }>("SELECT owner_id FROM events WHERE id = $1 FOR UPDATE", [
    eventId,
  ]);
  if (rows.length === 0) throw eventNotFound();
  if (rows[0].owner_id !== actor.id && !actor.isAdmin) throw new ApiError(403, "NOT_EVENT_OWNER");
}

export async function updateEvent(id: string, actor: Actor, input: EventInput) {
  await transaction(async (client) => {
    await lockOwnedEvent(client, id, actor);
    const registered = await countRegistrations(client, id);
    if (input.capacity !== null && input.capacity < registered) {
      throw new ApiError(409, "CAPACITY_BELOW_REGISTERED", { values: { count: registered }, field: "capacity" });
    }
    await client.query(
      `UPDATE events
       SET title = $2, host = $3, description = $4, location = $5,
           starts_at = $6, ends_at = $7, capacity = $8, updated_at = now()
       WHERE id = $1`,
      [id, input.title, input.host, input.description, input.location, input.startsAt, input.endsAt, input.capacity],
    );
    // Kapasitas dinaikkan (atau dilepas): yang menunggu langsung naik.
    await promoteWaitlist(client, id);
  });
  return (await getEvent(id))!;
}

export async function deleteEvent(id: string, actor: Actor) {
  // Pendaftarnya ikut terhapus karena foreign key memakai ON DELETE CASCADE.
  await transaction(async (client) => {
    await lockOwnedEvent(client, id, actor);
    await client.query("DELETE FROM events WHERE id = $1", [id]);
  });
}

export async function listRegistrations(eventId: string) {
  const rows = await query<RegistrationRow>(
    `${SELECT_REGISTRATION} WHERE r.event_id = $1 ORDER BY r.created_at, r.id`,
    [eventId],
  );
  return rows.map(toRegistration);
}

export async function findRegistration(eventId: string, userId: string) {
  const [row] = await query<RegistrationRow>(`${SELECT_REGISTRATION} WHERE r.event_id = $1 AND r.user_id = $2`, [
    eventId,
    userId,
  ]);
  return row ? toRegistration(row) : null;
}

const WAITLIST_SELECT = `
  SELECT w.id, w.event_id, w.user_id, u.name, u.email, w.created_at,
         row_number() OVER (PARTITION BY w.event_id ORDER BY w.created_at, w.id) AS position
  FROM event_waitlist w
  JOIN users u ON u.id = w.user_id`;

type WaitlistRow = {
  id: string;
  event_id: string;
  user_id: string;
  name: string;
  email: string;
  created_at: Date;
  position: number;
};

function toWaitlistEntry(row: WaitlistRow): WaitlistEntry {
  return {
    id: row.id,
    eventId: row.event_id,
    userId: row.user_id,
    name: row.name,
    email: row.email,
    position: row.position,
    createdAt: row.created_at,
  };
}

/**
 * Memindahkan orang dari daftar tunggu ke pendaftar selama masih ada kursi kosong, yang paling awal lebih
 * dulu. Dipanggil di transaksi yang sama dengan perubahan yang membuat kursi kosong (pembatalan, kapasitas
 * dinaikkan, akun dihapus), dengan baris acara sudah terkunci. Mengembalikan id akun yang dinaikkan.
 */
export async function promoteWaitlist(client: PoolClient, eventId: string) {
  const promoted: string[] = [];
  const { rows: events } = await client.query<{ capacity: number | null; ended: boolean }>(
    "SELECT capacity, ends_at < now() AS ended FROM events WHERE id = $1",
    [eventId],
  );
  // Acara yang sudah selesai tidak menaikkan siapa pun: kursi yang kosong sesudahnya tidak berguna lagi.
  if (events.length === 0 || events[0].ended) return promoted;
  const { capacity } = events[0];
  const registered = await countRegistrations(client, eventId);
  const free = capacity === null ? Number.MAX_SAFE_INTEGER : Math.max(capacity - registered, 0);
  if (free === 0) return promoted;
  const { rows: waiting } = await client.query<{ id: string; user_id: string }>(
    "SELECT id, user_id FROM event_waitlist WHERE event_id = $1 ORDER BY created_at, id LIMIT $2",
    [eventId, Math.min(free, 10000)],
  );
  for (const entry of waiting) {
    await client.query("DELETE FROM event_waitlist WHERE id = $1", [entry.id]);
    await client.query(
      "INSERT INTO registrations (event_id, user_id) VALUES ($1, $2) ON CONFLICT (event_id, user_id) DO NOTHING",
      [eventId, entry.user_id],
    );
    promoted.push(entry.user_id);
  }
  return promoted;
}

/**
 * Akun yang sedang masuk mendaftarkan dirinya sendiri ke acara. Kalau kuota penuh, ia masuk daftar tunggu
 * (di akhir antrean) dan naik otomatis saat ada kursi kosong.
 */
export async function createRegistration(eventId: string, userId: string): Promise<JoinResult> {
  try {
    const result = await transaction(async (client) => {
      const { rows } = await client.query<{ capacity: number | null; ended: boolean }>(
        "SELECT capacity, ends_at < now() AS ended FROM events WHERE id = $1 FOR UPDATE",
        [eventId],
      );
      const event = rows[0];
      if (!event) throw eventNotFound();
      if (event.ended) throw new ApiError(409, "EVENT_ENDED");
      // Dicek sebelum kuota: orang yang sudah terdaftar lebih perlu tahu itu daripada "kuota penuh".
      const existing = await client.query("SELECT 1 FROM registrations WHERE event_id = $1 AND user_id = $2", [
        eventId,
        userId,
      ]);
      if (existing.rowCount) throw new ApiError(409, "ALREADY_REGISTERED");
      const waiting = await client.query("SELECT 1 FROM event_waitlist WHERE event_id = $1 AND user_id = $2", [
        eventId,
        userId,
      ]);
      if (waiting.rowCount) throw new ApiError(409, "ALREADY_WAITLISTED");
      // Kursi kosong yang belum terisi dari antrean (seharusnya tidak ada) diberikan ke antrean lebih dulu.
      await promoteWaitlist(client, eventId);
      if (event.capacity !== null && (await countRegistrations(client, eventId)) >= event.capacity) {
        const inserted = await client.query<{ id: string }>(
          "INSERT INTO event_waitlist (event_id, user_id) VALUES ($1, $2) RETURNING id",
          [eventId, userId],
        );
        return { status: "waitlisted" as const, id: inserted.rows[0].id };
      }
      const inserted = await client.query<{ id: string }>(
        "INSERT INTO registrations (event_id, user_id) VALUES ($1, $2) RETURNING id",
        [eventId, userId],
      );
      return { status: "registered" as const, id: inserted.rows[0].id };
    });
    if (result.status === "waitlisted") {
      const [row] = await query<WaitlistRow>(`SELECT * FROM (${WAITLIST_SELECT}) q WHERE q.id = $1`, [result.id]);
      return { status: "waitlisted", entry: toWaitlistEntry(row) };
    }
    return { status: "registered", registration: (await findRegistrationById(result.id))! };
  } catch (error) {
    // Jaring pengaman: constraint registrations_once_per_user dan event_waitlist_once_per_user di database
    // (23505 = unique_violation) tetap menolak pendaftaran ganda walaupun pengecekan di atas terlewat.
    if ((error as { code?: unknown }).code === "23505") {
      throw new ApiError(
        409,
        (error as { constraint?: string }).constraint === "event_waitlist_once_per_user"
          ? "ALREADY_WAITLISTED"
          : "ALREADY_REGISTERED",
      );
    }
    throw error;
  }
}

async function findRegistrationById(id: string) {
  const [row] = await query<RegistrationRow>(`${SELECT_REGISTRATION} WHERE r.id = $1`, [id]);
  return row ? toRegistration(row) : null;
}

/**
 * Peserta membatalkan pendaftarannya sendiri, atau pemilik acara (atau admin) menghapus peserta. Kursi yang
 * kosong langsung diberikan ke orang pertama di daftar tunggu, di transaksi yang sama.
 */
export async function deleteRegistration(eventId: string, registrationId: string, actor: Actor) {
  await transaction(async (client) => {
    const { rows: locked } = await client.query("SELECT 1 FROM events WHERE id = $1 FOR UPDATE", [eventId]);
    if (locked.length === 0) throw new ApiError(404, "REGISTRATION_NOT_FOUND");
    const { rows } = await client.query<{ registrant: string; owner: string }>(
      `SELECT r.user_id AS registrant, e.owner_id AS owner
       FROM registrations r
       JOIN events e ON e.id = r.event_id
       WHERE r.id = $1 AND r.event_id = $2`,
      [registrationId, eventId],
    );
    if (rows.length === 0) throw new ApiError(404, "REGISTRATION_NOT_FOUND");
    const allowed = actor.isAdmin || rows[0].registrant === actor.id || rows[0].owner === actor.id;
    if (!allowed) throw new ApiError(403, "NOT_EVENT_OWNER");
    await client.query("DELETE FROM registrations WHERE id = $1", [registrationId]);
    await promoteWaitlist(client, eventId);
  });
}

/** Daftar tunggu satu acara, urut dari yang paling awal. */
export async function listWaitlist(eventId: string) {
  const rows = await query<WaitlistRow>(`${WAITLIST_SELECT} WHERE w.event_id = $1 ORDER BY w.created_at, w.id`, [
    eventId,
  ]);
  return rows.map(toWaitlistEntry);
}

/** Posisi akun ini di daftar tunggu acara, atau null kalau tidak sedang menunggu. */
export async function findWaitlistEntry(eventId: string, userId: string) {
  const [row] = await query<WaitlistRow>(
    `SELECT * FROM (${WAITLIST_SELECT} WHERE w.event_id = $1) q WHERE q.user_id = $2`,
    [eventId, userId],
  );
  return row ? toWaitlistEntry(row) : null;
}

/** Acara yang sedang ditunggu akun ini, beserta posisinya. */
export async function listWaitlistedBy(userId: string) {
  const rows = await query<EventRow & { position: number }>(
    `SELECT e.id, e.owner_id, e.title, e.host, e.description, e.location, e.starts_at, e.ends_at, e.capacity,
            e.created_at, e.updated_at,
            (SELECT count(*) FROM registrations r WHERE r.event_id = e.id) AS registered_count,
            ARRAY(SELECT u.name FROM registrations r JOIN users u ON u.id = r.user_id
                  WHERE r.event_id = e.id ORDER BY r.created_at, r.id LIMIT 3) AS first_attendees,
            q.position
     FROM (SELECT w.event_id, w.user_id,
                  row_number() OVER (PARTITION BY w.event_id ORDER BY w.created_at, w.id) AS position
           FROM event_waitlist w) q
     JOIN events e ON e.id = q.event_id
     WHERE q.user_id = $1
     ORDER BY e.starts_at, e.id`,
    [userId],
  );
  return rows.map((row) => ({ event: toEvent(row), position: row.position }));
}

/** Keluar dari daftar tunggu: oleh orang itu sendiri, pemilik acara, atau admin. */
export async function deleteWaitlistEntry(eventId: string, entryId: string, actor: Actor) {
  const [row] = await query<{ user_id: string; owner_id: string }>(
    `SELECT w.user_id, e.owner_id
     FROM event_waitlist w JOIN events e ON e.id = w.event_id
     WHERE w.id = $1 AND w.event_id = $2`,
    [entryId, eventId],
  );
  if (!row) throw new ApiError(404, "WAITLIST_NOT_FOUND");
  if (!actor.isAdmin && row.user_id !== actor.id && row.owner_id !== actor.id) {
    throw new ApiError(403, "NOT_EVENT_OWNER");
  }
  await query("DELETE FROM event_waitlist WHERE id = $1", [entryId]);
}

type AttendanceRow = RegistrationRow & { checked_in_at: Date | null };

const SELECT_ATTENDANCE = `
  SELECT r.id, r.event_id, r.user_id, u.name, u.email, r.created_at, r.checked_in_at
  FROM registrations r
  JOIN users u ON u.id = r.user_id`;

function toAttendance(row: AttendanceRow): Attendance {
  return { ...toRegistration(row), checkedInAt: row.checked_in_at };
}

/** Pendaftar satu acara dengan status hadirnya. Hanya untuk pemilik acara dan admin (dicek pemanggil). */
export async function listAttendance(eventId: string) {
  const rows = await query<AttendanceRow>(`${SELECT_ATTENDANCE} WHERE r.event_id = $1 ORDER BY u.name, r.id`, [
    eventId,
  ]);
  return rows.map(toAttendance);
}

/** Tiket milik akun ini di acara tersebut: kode yang masuk ke QR, dan sudah hadir atau belum. */
export async function findMyTicket(eventId: string, userId: string) {
  const [row] = await query<{ id: string; ticket: string; checked_in_at: Date | null }>(
    "SELECT id, ticket, checked_in_at FROM registrations WHERE event_id = $1 AND user_id = $2",
    [eventId, userId],
  );
  return row ? { registrationId: row.id, ticket: row.ticket, checkedInAt: row.checked_in_at } : null;
}

/** Mencari pendaftar lewat kode tiketnya, dalam acara ini saja. */
export async function findAttendanceByTicket(eventId: string, ticket: string) {
  if (!/^[0-9a-f]{32}$/.test(ticket)) return null;
  const [row] = await query<AttendanceRow>(`${SELECT_ATTENDANCE} WHERE r.event_id = $1 AND r.ticket = $2`, [
    eventId,
    ticket,
  ]);
  return row ? toAttendance(row) : null;
}

/**
 * Mencatat kehadiran satu pendaftar, lewat id pendaftarannya (mengetuk nama) atau kode tiketnya (memindai QR).
 * Hanya pemilik acara dan admin. Mencatat dua kali tidak mengubah waktu hadir pertama: alreadyCheckedIn true.
 */
export async function checkIn(eventId: string, actor: Actor, target: { registrationId: string } | { ticket: string }) {
  await assertCanManage(eventId, actor);
  const byTicket = "ticket" in target;
  const value = byTicket ? target.ticket : target.registrationId;
  if (byTicket && !/^[0-9a-f]{32}$/.test(value)) throw new ApiError(404, "TICKET_NOT_FOUND");
  // Baris pendaftaran dikunci dulu (FOR UPDATE): kalau dua petugas memindai tiket yang sama bersamaan,
  // yang kedua menunggu, lalu membaca waktu hadir yang sudah diisi yang pertama dan melapor "sudah hadir".
  return transaction(async (client) => {
    const { rows } = await client.query<{ id: string; checked_in_at: Date | null }>(
      `SELECT id, checked_in_at FROM registrations
       WHERE event_id = $1 AND ${byTicket ? "ticket" : "id"} = $2 FOR UPDATE`,
      [eventId, value],
    );
    const target = rows[0];
    if (!target) throw new ApiError(404, byTicket ? "TICKET_NOT_FOUND" : "REGISTRATION_NOT_FOUND");
    if (target.checked_in_at === null) {
      await client.query("UPDATE registrations SET checked_in_at = now() WHERE id = $1 AND checked_in_at IS NULL", [
        target.id,
      ]);
    }
    const { rows: attendance } = await client.query<AttendanceRow>(`${SELECT_ATTENDANCE} WHERE r.id = $1`, [target.id]);
    return { attendance: toAttendance(attendance[0]), alreadyCheckedIn: target.checked_in_at !== null };
  });
}

/** Membatalkan catatan hadir yang salah ketuk. */
export async function undoCheckIn(eventId: string, actor: Actor, registrationId: string) {
  await assertCanManage(eventId, actor);
  const rows = await query<{ id: string }>(
    "UPDATE registrations SET checked_in_at = NULL WHERE id = $1 AND event_id = $2 RETURNING id",
    [registrationId, eventId],
  );
  if (rows.length === 0) throw new ApiError(404, "REGISTRATION_NOT_FOUND");
  const [row] = await query<AttendanceRow>(`${SELECT_ATTENDANCE} WHERE r.id = $1`, [registrationId]);
  return toAttendance(row);
}
