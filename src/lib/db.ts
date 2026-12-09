import { Pool, types, type PoolClient, type QueryResultRow } from "pg";
import { log } from "./log";
import { observeDb, registerPool } from "./metrics";

// count(*) bertipe BIGINT, yang dikirim Postgres sebagai teks. Jumlah pendaftar jauh di bawah 2^53,
// jadi aman diubah menjadi number biasa.
types.setTypeParser(types.builtins.INT8, (value) => Number(value));

function createPool() {
  const pool = new Pool({
    // Di Docker Compose nilainya datang dari DB_*. Saat `pnpm dev`, password dibaca dari APP_DB_PASSWORD di .env.
    // Web selalu terhubung sebagai kumpul_app (bukan pemilik database), jadi Row Level Security berlaku.
    host: process.env.DB_HOST ?? "localhost",
    port: Number(process.env.DB_PORT ?? process.env.DB_PORT_LOCAL ?? 5432),
    database: process.env.DB_NAME ?? process.env.POSTGRES_DB ?? "kumpul",
    user: process.env.DB_USER ?? "kumpul_app",
    password: process.env.DB_PASSWORD ?? process.env.APP_DB_PASSWORD,
    max: 10,
    // Kalau database mati, request langsung gagal dalam 3 detik, tidak menggantung.
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 5000,
    // Transaksi yang terbuka tanpa aktivitas lebih dari 15 detik diputus server.
    idle_in_transaction_session_timeout: 15_000,
    application_name: "kumpul-web",
  });
  // Koneksi idle yang putus (misalnya container db dihentikan) memicu event ini.
  // Tanpa listener, proses Node akan crash.
  pool.on("error", (error) => {
    log("warn", "koneksi database idle terputus", { error: error.message });
  });
  return pool;
}

// Saat `next dev`, modul dimuat ulang setiap file berubah. Pool disimpan di globalThis
// supaya tidak membuat pool baru (dan koneksi baru) setiap kali.
const globalForDb = globalThis as typeof globalThis & { kumpulPool?: Pool };
const pool = (globalForDb.kumpulPool ??= createPool());
registerPool(pool);

export async function query<Row extends QueryResultRow>(text: string, values: unknown[] = []) {
  const startedAt = performance.now();
  try {
    const result = await pool.query<Row>(text, values);
    return result.rows;
  } finally {
    observeDb("query", (performance.now() - startedAt) / 1000);
  }
}

export async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
  const startedAt = performance.now();
  try {
    const client = await pool.connect();
    let broken = false;
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      // Kalau ROLLBACK juga gagal, koneksinya rusak: buang dari pool, jangan dipakai lagi.
      await client.query("ROLLBACK").catch(() => {
        broken = true;
      });
      throw error;
    } finally {
      client.release(broken);
    }
  } finally {
    observeDb("transaction", (performance.now() - startedAt) / 1000);
  }
}

/**
 * Transaksi atas nama satu pengguna. Kebijakan RLS membaca identitas ini lewat app_user_id().
 * userId null berarti tamu: tabel pribadi tidak mengembalikan baris apa pun.
 * Isi callback hanya query SQL. Jangan menunggu fetch, layanan embedding, atau API AI di dalamnya:
 * koneksi tertahan selama callback berjalan, dan pool hanya berisi 10 koneksi.
 */
export function withUser<T>(userId: string | null, work: (client: PoolClient) => Promise<T>) {
  return transaction(async (client) => {
    await client.query("SELECT set_config('app.user_id', $1, true)", [userId ?? ""]);
    return work(client);
  });
}
