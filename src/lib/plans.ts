import type { PoolClient } from "pg";
import { withUser } from "./db";
import { ApiError } from "./http";
import type { AvailabilityInput, FinalizeInput, PlaceInput, PlanInput, PlanUpdateInput, SlotInput } from "./validation";

// Semua query rencana berjalan lewat withUser, jadi Row Level Security yang menentukan siapa melihat dan
// mengubah apa: peserta membaca, pemilik mengatur waktu dan menetapkan, setiap peserta hanya menulis jawaban
// dan suaranya sendiri. Kode di sini tidak menambahkan filter hak akses sendiri; ia hanya menjelaskan
// penolakan dari database (42501 atau 0 baris) dengan satu pembacaan tambahan, supaya klien mendapat kode
// error yang tepat. Pembacaan memakai SELECT biasa: di bawah RLS, FOR UPDATE butuh hak dan kebijakan UPDATE.
// Penguncian dilakukan di database (plan_join, plan_remove_participant, dan trigger batas 12).

export type PlanStatus = "open" | "final";
export type PlanAnswer = "yes" | "maybe" | "no";

export type PlanSlot = {
  id: string;
  startsAt: Date;
  endsAt: Date;
  yes: number;
  maybe: number;
  no: number;
  myAnswer: PlanAnswer | null;
  answers: { userId: string; answer: PlanAnswer }[];
};

export type PlanPlace = {
  id: string;
  name: string;
  detail: string;
  createdBy: string | null;
  createdByName: string | null;
  votes: number;
  voters: string[];
  myVote: boolean;
  canRemove: boolean;
};

export type PlanParticipant = { userId: string; name: string; joinedAt: Date; isOwner: boolean };

export type Plan = {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  description: string;
  status: PlanStatus;
  finalSlotId: string | null;
  finalPlaceId: string | null;
  eventId: string | null;
  isOwner: boolean;
  /** Waktu dengan "bisa" terbanyak, lalu "mungkin" terbanyak, lalu paling awal; null bila belum ada jawaban. */
  bestSlotId: string | null;
  slots: PlanSlot[];
  places: PlanPlace[];
  participants: PlanParticipant[];
  createdAt: Date;
  updatedAt: Date;
};

export type PlanSummary = {
  id: string;
  title: string;
  status: PlanStatus;
  ownerId: string;
  ownerName: string;
  isOwner: boolean;
  participantCount: number;
  slotCount: number;
  placeCount: number;
  /** Waktu yang belum dijawab akun ini. */
  unansweredCount: number;
  finalStartsAt: Date | null;
  finalEndsAt: Date | null;
  finalPlaceName: string | null;
  updatedAt: Date;
};

/** Yang ditunjukkan tautan rencana kepada yang belum bergabung, termasuk tamu. */
export type PlanPreview = {
  id: string;
  title: string;
  ownerName: string;
  status: PlanStatus;
  participantCount: number;
  slotCount: number;
  placeCount: number;
  isMember: boolean;
  canJoin: boolean;
};

const planNotFound = () => new ApiError(404, "PLAN_NOT_FOUND");

function pgCode(error: unknown) {
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

/** Penolakan oleh database yang perlu dijelaskan dengan membaca keadaan rencana. */
class Denied extends Error {}

/** Mengubah pelanggaran constraint menjadi error API; selain itu error dilempar ulang apa adanya. */
function mapConstraint(error: unknown): unknown {
  const code = pgCode(error);
  const constraint = (error as { constraint?: unknown }).constraint;
  if (code === "KP001") return new ApiError(409, "PLAN_LIMIT_REACHED");
  if (code === "23505" && constraint === "plan_slots_unique_time") {
    return new ApiError(409, "SLOT_EXISTS", { field: "slots" });
  }
  if (code === "23503") {
    switch (constraint) {
      case "plans_final_slot_fk":
      case "plan_availability_slot_fk":
        return new ApiError(404, "SLOT_NOT_FOUND", { field: "slotId" });
      case "plans_final_place_fk":
      case "plan_place_votes_place_fk":
        return new ApiError(404, "PLACE_NOT_FOUND", { field: "placeId" });
      case "plan_availability_participant_fk":
      case "plan_place_votes_participant_fk":
        return new ApiError(403, "NOT_PLAN_MEMBER");
    }
  }
  return error;
}

type PlanState = { ownerId: string; isOwner: boolean; status: PlanStatus };

/**
 * Menjelaskan kenapa sebuah perubahan ditolak: rencana tidak terlihat (404, atau 403 bila tautannya sah tetapi
 * akun ini bukan peserta), bukan pemilik (403), atau sudah ditetapkan (409). Mengembalikan keadaan rencana bila
 * semua syarat terpenuhi, supaya pemanggil bisa memilih error yang lebih spesifik.
 */
async function explain(userId: string, planId: string, need: { owner?: boolean; open?: boolean }) {
  const state = await withUser(userId, async (client) => {
    const { rows } = await client.query<{ owner_id: string; status: PlanStatus }>(
      "SELECT owner_id, status FROM plans WHERE id = $1",
      [planId],
    );
    return rows[0]
      ? ({
          ownerId: rows[0].owner_id,
          isOwner: rows[0].owner_id === userId,
          status: rows[0].status,
        } satisfies PlanState)
      : null;
  });
  if (!state) {
    const preview = await getPlanPreview(userId, planId);
    throw preview ? new ApiError(403, "NOT_PLAN_MEMBER") : planNotFound();
  }
  if (need.owner && !state.isOwner) throw new ApiError(403, "NOT_PLAN_OWNER");
  if (need.open && state.status !== "open") throw new ApiError(409, "PLAN_CLOSED");
  return state;
}

/** Menjalankan perubahan; penolakan RLS (42501) atau Denied dijelaskan lewat explain. */
async function change<T>(
  userId: string,
  planId: string,
  need: { owner?: boolean; open?: boolean },
  work: (client: PoolClient) => Promise<T>,
) {
  try {
    return await withUser(userId, work);
  } catch (error) {
    if (error instanceof Denied || pgCode(error) === "42501") {
      await explain(userId, planId, need);
      // Semua syarat terpenuhi tetapi tetap ditolak: keadaan berubah di antara kedua transaksi.
      throw new ApiError(409, "PLAN_CLOSED");
    }
    throw mapConstraint(error);
  }
}

type PlanRow = {
  id: string;
  owner_id: string;
  owner_name: string;
  title: string;
  description: string;
  status: PlanStatus;
  final_slot_id: string | null;
  final_place_id: string | null;
  event_id: string | null;
  created_at: Date;
  updated_at: Date;
};

type SlotRow = {
  id: string;
  starts_at: Date;
  ends_at: Date;
  yes: number;
  maybe: number;
  no: number;
  my_answer: PlanAnswer | null;
  answers: { userId: string; answer: PlanAnswer }[];
  best_rank: number;
};

type PlaceRow = {
  id: string;
  name: string;
  detail: string;
  created_by: string | null;
  created_by_name: string | null;
  votes: number;
  voters: string[];
  my_vote: boolean;
};

type ParticipantRow = { user_id: string; name: string; joined_at: Date };

/** Rencana lengkap untuk peserta, atau null bila akun ini bukan peserta (atau rencananya tidak ada). */
export async function getPlan(userId: string, id: string): Promise<Plan | null> {
  return withUser(userId, async (client) => {
    const { rows } = await client.query<PlanRow>(
      `SELECT p.id, p.owner_id, u.name AS owner_name, p.title, p.description, p.status, p.final_slot_id,
              p.final_place_id, p.event_id, p.created_at, p.updated_at
       FROM plans p
       JOIN users u ON u.id = p.owner_id
       WHERE p.id = $1`,
      [id],
    );
    const plan = rows[0];
    if (!plan) return null;

    const slots = await client.query<SlotRow>(
      `SELECT s.id, s.starts_at, s.ends_at,
              count(*) FILTER (WHERE a.answer = 'yes') AS yes,
              count(*) FILTER (WHERE a.answer = 'maybe') AS maybe,
              count(*) FILTER (WHERE a.answer = 'no') AS no,
              min(a.answer) FILTER (WHERE a.user_id = $2) AS my_answer,
              coalesce(json_agg(json_build_object('userId', a.user_id, 'answer', a.answer) ORDER BY a.updated_at, a.user_id)
                       FILTER (WHERE a.user_id IS NOT NULL), '[]') AS answers,
              CASE WHEN count(*) FILTER (WHERE a.answer IN ('yes', 'maybe')) = 0 THEN 0
                   ELSE row_number() OVER (ORDER BY count(*) FILTER (WHERE a.answer = 'yes') DESC,
                                                    count(*) FILTER (WHERE a.answer = 'maybe') DESC,
                                                    s.starts_at, s.ends_at, s.id)
              END AS best_rank
       FROM plan_slots s
       LEFT JOIN plan_availability a ON a.slot_id = s.id
       WHERE s.plan_id = $1
       GROUP BY s.id
       ORDER BY s.starts_at, s.ends_at, s.id`,
      [id, userId],
    );
    const places = await client.query<PlaceRow>(
      `SELECT pl.id, pl.name, pl.detail, pl.created_by, u.name AS created_by_name,
              count(v.user_id) AS votes,
              coalesce(array_agg(v.user_id::text ORDER BY v.created_at, v.user_id) FILTER (WHERE v.user_id IS NOT NULL),
                       '{}') AS voters,
              coalesce(bool_or(v.user_id = $2), false) AS my_vote
       FROM plan_places pl
       LEFT JOIN users u ON u.id = pl.created_by
       LEFT JOIN plan_place_votes v ON v.place_id = pl.id
       WHERE pl.plan_id = $1
       GROUP BY pl.id, u.name
       ORDER BY pl.created_at, pl.id`,
      [id, userId],
    );
    const participants = await client.query<ParticipantRow>(
      `SELECT pp.user_id, u.name, pp.joined_at
       FROM plan_participants pp
       JOIN users u ON u.id = pp.user_id
       WHERE pp.plan_id = $1
       ORDER BY pp.joined_at, pp.user_id`,
      [id],
    );

    const isOwner = plan.owner_id === userId;
    const best = slots.rows.find((row) => Number(row.best_rank) === 1);
    return {
      id: plan.id,
      ownerId: plan.owner_id,
      ownerName: plan.owner_name,
      title: plan.title,
      description: plan.description,
      status: plan.status,
      finalSlotId: plan.final_slot_id,
      finalPlaceId: plan.final_place_id,
      eventId: plan.event_id,
      isOwner,
      bestSlotId: best?.id ?? null,
      slots: slots.rows.map((row) => ({
        id: row.id,
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        yes: row.yes,
        maybe: row.maybe,
        no: row.no,
        myAnswer: row.my_answer,
        answers: row.answers,
      })),
      places: places.rows.map((row) => ({
        id: row.id,
        name: row.name,
        detail: row.detail,
        createdBy: row.created_by,
        createdByName: row.created_by_name,
        votes: row.votes,
        voters: row.voters,
        myVote: row.my_vote,
        canRemove: plan.status === "open" && (isOwner || row.created_by === userId),
      })),
      participants: participants.rows.map((row) => ({
        userId: row.user_id,
        name: row.name,
        joinedAt: row.joined_at,
        isOwner: row.user_id === plan.owner_id,
      })),
      createdAt: plan.created_at,
      updatedAt: plan.updated_at,
    };
  });
}

async function requirePlan(userId: string, id: string) {
  const plan = await getPlan(userId, id);
  if (!plan) throw planNotFound();
  return plan;
}

/** Pratinjau lewat tautan, untuk siapa pun (userId null = tamu). null bila rencananya tidak ada. */
export async function getPlanPreview(userId: string | null, id: string): Promise<PlanPreview | null> {
  return withUser(userId, async (client) => {
    const { rows } = await client.query<{
      id: string;
      title: string;
      owner_name: string;
      status: PlanStatus;
      participant_count: number;
      slot_count: number;
      place_count: number;
      is_member: boolean;
      can_join: boolean;
    }>("SELECT * FROM plan_preview($1)", [id]);
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      title: row.title,
      ownerName: row.owner_name,
      status: row.status,
      participantCount: row.participant_count,
      slotCount: row.slot_count,
      placeCount: row.place_count,
      isMember: row.is_member,
      canJoin: row.can_join && !row.is_member,
    };
  });
}

/** Rencana yang diikuti akun ini (termasuk buatannya sendiri): yang masih terbuka dulu, lalu yang terbaru. */
export async function listMyPlans(userId: string): Promise<PlanSummary[]> {
  return withUser(userId, async (client) => {
    const { rows } = await client.query<{
      id: string;
      title: string;
      status: PlanStatus;
      owner_id: string;
      owner_name: string;
      participant_count: number;
      slot_count: number;
      place_count: number;
      unanswered_count: number;
      final_starts_at: Date | null;
      final_ends_at: Date | null;
      final_place_name: string | null;
      updated_at: Date;
    }>(
      `SELECT p.id, p.title, p.status, p.owner_id, u.name AS owner_name, p.updated_at,
              (SELECT count(*) FROM plan_participants pp WHERE pp.plan_id = p.id) AS participant_count,
              (SELECT count(*) FROM plan_slots s WHERE s.plan_id = p.id) AS slot_count,
              (SELECT count(*) FROM plan_places pl WHERE pl.plan_id = p.id) AS place_count,
              (SELECT count(*) FROM plan_slots s
               WHERE s.plan_id = p.id
                 AND NOT EXISTS (SELECT 1 FROM plan_availability a WHERE a.slot_id = s.id AND a.user_id = $1)
              ) AS unanswered_count,
              fs.starts_at AS final_starts_at, fs.ends_at AS final_ends_at, fp.name AS final_place_name
       FROM plans p
       JOIN users u ON u.id = p.owner_id
       LEFT JOIN plan_slots fs ON fs.id = p.final_slot_id
       LEFT JOIN plan_places fp ON fp.id = p.final_place_id
       ORDER BY p.status = 'open' DESC, p.updated_at DESC, p.id`,
      [userId],
    );
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      status: row.status,
      ownerId: row.owner_id,
      ownerName: row.owner_name,
      isOwner: row.owner_id === userId,
      participantCount: row.participant_count,
      slotCount: row.slot_count,
      placeCount: row.place_count,
      unansweredCount: row.status === "open" ? row.unanswered_count : 0,
      finalStartsAt: row.final_starts_at,
      finalEndsAt: row.final_ends_at,
      finalPlaceName: row.final_place_name,
      updatedAt: row.updated_at,
    }));
  });
}

/**
 * Membuat rencana beserta waktu dan tempatnya dalam satu transaksi. Rencana, waktu, dan tempat disisipkan
 * dengan pernyataan terpisah: kebijakan RLS memanggil fungsi bantu yang hanya melihat pernyataan sebelumnya.
 */
export async function createPlan(userId: string, input: PlanInput) {
  const id = await withUser(userId, async (client) => {
    const { rows } = await client.query<{ id: string }>(
      "INSERT INTO plans (owner_id, title, description) VALUES ($1, $2, $3) RETURNING id",
      [userId, input.title, input.description],
    );
    const planId = rows[0].id;
    for (const slot of input.slots) {
      await client.query("INSERT INTO plan_slots (plan_id, starts_at, ends_at) VALUES ($1, $2, $3)", [
        planId,
        slot.startsAt,
        slot.endsAt,
      ]);
    }
    for (const place of input.places) {
      await client.query("INSERT INTO plan_places (plan_id, name, detail, created_by) VALUES ($1, $2, $3, $4)", [
        planId,
        place.name,
        place.detail,
        userId,
      ]);
    }
    return planId;
  }).catch((error: unknown) => {
    throw mapConstraint(error);
  });
  return requirePlan(userId, id);
}

/** Pemilik mengubah judul dan deskripsi (juga setelah ditetapkan). */
export async function updatePlan(userId: string, id: string, input: PlanUpdateInput) {
  const updated = await withUser(userId, async (client) => {
    const { rowCount } = await client.query(
      "UPDATE plans SET title = $2, description = $3, updated_at = now() WHERE id = $1",
      [id, input.title, input.description],
    );
    return rowCount ?? 0;
  });
  if (updated === 0) {
    await explain(userId, id, { owner: true });
    throw planNotFound();
  }
  return requirePlan(userId, id);
}

/** Pemilik menghapus rencana; peserta, waktu, tempat, jawaban, dan suara ikut terhapus. */
export async function deletePlan(userId: string, id: string) {
  const deleted = await withUser(userId, async (client) => {
    const { rowCount } = await client.query("DELETE FROM plans WHERE id = $1", [id]);
    return rowCount ?? 0;
  });
  if (deleted === 0) {
    await explain(userId, id, { owner: true });
    throw planNotFound();
  }
}

/** Bergabung lewat tautan. Akun yang pernah dikeluarkan mendapat 404, seperti rencana yang tidak ada. */
export async function joinPlan(userId: string, id: string) {
  const result = await withUser(userId, async (client) => {
    const { rows } = await client.query<{ result: string }>("SELECT plan_join($1) AS result", [id]);
    return rows[0].result;
  });
  if (result === "full") throw new ApiError(409, "PLAN_FULL");
  if (result !== "joined") throw planNotFound();
  return requirePlan(userId, id);
}

/** Peserta keluar sendiri. Jawaban dan suaranya ikut terhapus (foreign key ON DELETE CASCADE). */
export async function leavePlan(userId: string, id: string) {
  const deleted = await withUser(userId, async (client) => {
    const { rowCount } = await client.query("DELETE FROM plan_participants WHERE plan_id = $1 AND user_id = $2", [
      id,
      userId,
    ]);
    return rowCount ?? 0;
  });
  if (deleted === 0) {
    const state = await explain(userId, id, {});
    throw state.isOwner ? new ApiError(409, "OWNER_STAYS") : new ApiError(404, "PARTICIPANT_NOT_FOUND");
  }
}

/** Pemilik mengeluarkan peserta; akun itu tidak bisa bergabung lagi. */
export async function removeParticipant(userId: string, id: string, participantId: string) {
  const removed = await withUser(userId, async (client) => {
    const { rows } = await client.query<{ removed: boolean }>("SELECT plan_remove_participant($1, $2) AS removed", [
      id,
      participantId,
    ]);
    return rows[0].removed;
  });
  if (!removed) {
    const state = await explain(userId, id, { owner: true });
    throw state.ownerId === participantId
      ? new ApiError(409, "OWNER_STAYS")
      : new ApiError(404, "PARTICIPANT_NOT_FOUND");
  }
}

/** Pemilik menambah usulan waktu selama rencana terbuka. */
export async function addSlot(userId: string, id: string, input: SlotInput) {
  await change(userId, id, { owner: true, open: true }, (client) =>
    client.query("INSERT INTO plan_slots (plan_id, starts_at, ends_at) VALUES ($1, $2, $3)", [
      id,
      input.startsAt,
      input.endsAt,
    ]),
  );
  return requirePlan(userId, id);
}

export async function removeSlot(userId: string, id: string, slotId: string) {
  const deleted = await change(userId, id, { owner: true, open: true }, async (client) => {
    const { rowCount } = await client.query("DELETE FROM plan_slots WHERE id = $1 AND plan_id = $2", [slotId, id]);
    return rowCount ?? 0;
  });
  if (deleted === 0) {
    await explain(userId, id, { owner: true, open: true });
    throw new ApiError(404, "SLOT_NOT_FOUND");
  }
}

/** Peserta mengusulkan tempat atas namanya sendiri selama rencana terbuka. */
export async function addPlace(userId: string, id: string, input: PlaceInput) {
  await change(userId, id, { open: true }, (client) =>
    client.query("INSERT INTO plan_places (plan_id, name, detail, created_by) VALUES ($1, $2, $3, $4)", [
      id,
      input.name,
      input.detail,
      userId,
    ]),
  );
  return requirePlan(userId, id);
}

/** Yang mengusulkan atau pemilik menghapus tempat selama rencana terbuka. */
export async function removePlace(userId: string, id: string, placeId: string) {
  const deleted = await change(userId, id, { open: true }, async (client) => {
    const { rowCount } = await client.query("DELETE FROM plan_places WHERE id = $1 AND plan_id = $2", [placeId, id]);
    return rowCount ?? 0;
  });
  if (deleted === 0) {
    await explain(userId, id, { open: true });
    const exists = await withUser(userId, async (client) => {
      const { rowCount } = await client.query("SELECT 1 FROM plan_places WHERE id = $1 AND plan_id = $2", [
        placeId,
        id,
      ]);
      return (rowCount ?? 0) > 0;
    });
    throw exists ? new ApiError(403, "NOT_PLAN_OWNER") : new ApiError(404, "PLACE_NOT_FOUND");
  }
}

/** Rencana harus terlihat (peserta) dan masih terbuka sebelum jawaban atau suara ditulis. */
async function assertOpen(client: PoolClient, id: string) {
  const { rows } = await client.query<{ status: PlanStatus }>("SELECT status FROM plans WHERE id = $1", [id]);
  if (rows[0]?.status !== "open") throw new Denied();
}

/** Jawaban akun ini untuk beberapa waktu sekaligus. Waktu yang sama dua kali: yang terakhir dipakai. */
export async function setAvailability(userId: string, id: string, input: AvailabilityInput) {
  const answers = new Map(input.answers.map((item) => [item.slotId, item.answer]));
  await change(userId, id, { open: true }, async (client) => {
    await assertOpen(client, id);
    if (answers.size === 0) return;
    await client.query(
      `INSERT INTO plan_availability (slot_id, plan_id, user_id, answer)
       SELECT a.slot_id, $1, $2, a.answer FROM unnest($3::uuid[], $4::text[]) AS a (slot_id, answer)
       ON CONFLICT (slot_id, user_id) DO UPDATE SET answer = EXCLUDED.answer, updated_at = now()`,
      [id, userId, [...answers.keys()], [...answers.values()]],
    );
  });
  return requirePlan(userId, id);
}

/** Pilihan tempat akun ini (approval voting): daftar ini menggantikan pilihan sebelumnya. */
export async function setVotes(userId: string, id: string, placeIds: string[]) {
  const unique = [...new Set(placeIds)];
  await change(userId, id, { open: true }, async (client) => {
    await assertOpen(client, id);
    await client.query(
      "DELETE FROM plan_place_votes WHERE plan_id = $1 AND user_id = $2 AND NOT (place_id = ANY ($3::uuid[]))",
      [id, userId, unique],
    );
    if (unique.length === 0) return;
    await client.query(
      `INSERT INTO plan_place_votes (place_id, plan_id, user_id)
       SELECT place_id, $1, $2 FROM unnest($3::uuid[]) AS v (place_id)
       ON CONFLICT (place_id, user_id) DO NOTHING`,
      [id, userId, unique],
    );
  });
  return requirePlan(userId, id);
}

/** Pemilik menetapkan waktu (dan tempat, bila ada) dari rencana ini sendiri. */
export async function finalizePlan(userId: string, id: string, input: FinalizeInput) {
  const updated = await change(userId, id, { owner: true }, async (client) => {
    const { rowCount } = await client.query(
      `UPDATE plans SET status = 'final', final_slot_id = $2, final_place_id = $3, updated_at = now()
       WHERE id = $1`,
      [id, input.slotId, input.placeId],
    );
    return rowCount ?? 0;
  });
  if (updated === 0) {
    await explain(userId, id, { owner: true });
    throw planNotFound();
  }
  return requirePlan(userId, id);
}

/**
 * "Terbitkan sebagai acara": acara dibuat dan dikaitkan ke rencana dalam satu transaksi, jadi tidak ada acara
 * yang terbit tanpa kaitan (atau sebaliknya). Hanya pemilik rencana, hanya setelah ditetapkan, dan satu rencana
 * satu acara. RLS juga memastikan event_id hanya menunjuk acara milik orang yang sama. createEvent menjalankan
 * INSERT acara di koneksi yang diberikan dan mengembalikan id-nya.
 */
export async function publishPlanEvent(
  userId: string,
  planId: string,
  createEvent: (client: PoolClient) => Promise<string>,
) {
  try {
    return await withUser(userId, async (client) => {
      const eventId = await createEvent(client);
      const { rowCount } = await client.query(
        `UPDATE plans SET event_id = $2, updated_at = now()
         WHERE id = $1 AND status = 'final' AND event_id IS NULL`,
        [planId, eventId],
      );
      if (!rowCount) throw new Denied();
      return eventId;
    });
  } catch (error) {
    if (!(error instanceof Denied) && pgCode(error) !== "42501") throw error;
  }
  const state = await explain(userId, planId, { owner: true });
  throw new ApiError(409, state.status === "final" ? "PLAN_ALREADY_PUBLISHED" : "PLAN_NOT_FINAL");
}

/** Pemilik membuka kembali rencana; waktu dan tempat yang ditetapkan dikosongkan. */
export async function reopenPlan(userId: string, id: string) {
  const updated = await withUser(userId, async (client) => {
    const { rowCount } = await client.query(
      `UPDATE plans SET status = 'open', final_slot_id = NULL, final_place_id = NULL, updated_at = now()
       WHERE id = $1`,
      [id],
    );
    return rowCount ?? 0;
  });
  if (updated === 0) {
    await explain(userId, id, { owner: true });
    throw planNotFound();
  }
  return requirePlan(userId, id);
}
