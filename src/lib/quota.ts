import { withUser } from "./db";

// Kuota fitur AI (hanya untuk demo): per akun per hari dan total per hari, dihitung oleh database.
// Setiap fungsi berjalan di transaksi pendeknya sendiri, jadi tidak ada koneksi yang tertahan selama
// jawaban AI ditulis.

function limit(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}

export const AI_DAILY_USER_LIMIT = limit("AI_DAILY_USER_LIMIT", 10);
export const AI_DAILY_GLOBAL_LIMIT = limit("AI_DAILY_GLOBAL_LIMIT", 300);

export type ConsumeResult = "ok" | "user_limit" | "global_limit";

/** Memakai satu kuota. `day` adalah hari (WIB) yang dibebani, untuk pengembalian kuota nanti. */
export async function consumeQuota(userId: string) {
  return withUser(userId, async (client) => {
    // ai_today() memakai now(), yaitu waktu awal transaksi, jadi sama dengan hari yang dipakai ai_consume.
    const { rows } = await client.query<{ result: ConsumeResult; day: string }>(
      "SELECT public.ai_consume($1, $2) AS result, public.ai_today()::text AS day",
      [AI_DAILY_USER_LIMIT, AI_DAILY_GLOBAL_LIMIT],
    );
    return rows[0];
  });
}

export async function refundQuota(userId: string, day: string) {
  await withUser(userId, (client) => client.query("SELECT public.ai_refund($1::date)", [day]));
}

export async function recordTokens(
  userId: string,
  kind: "ask" | "draft",
  model: string,
  input: number,
  output: number,
) {
  await withUser(userId, (client) =>
    client.query("SELECT public.ai_record($1, $2, $3, $4)", [kind, model, input, output]),
  );
}

/** Sisa kuota hari ini untuk satu akun. */
export async function remainingQuota(userId: string) {
  const used = await withUser(userId, async (client) => {
    const { rows } = await client.query<{ requests: number }>(
      "SELECT requests FROM ai_usage WHERE day = public.ai_today()",
    );
    return rows[0]?.requests ?? 0;
  });
  return { limit: AI_DAILY_USER_LIMIT, used, remaining: Math.max(AI_DAILY_USER_LIMIT - used, 0) };
}
