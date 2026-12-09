import type { PoolClient } from "pg";
import { withUser } from "./db";
import { countSearch } from "./metrics";

// Semua query pencarian ada di file ini. Pencarian hibrida menggabungkan dua peringkat:
// - kata kunci: full-text search PostgreSQL (konfigurasi 'indonesian'), diurutkan ts_rank_cd;
// - makna: jarak kosinus embedding pgvector (indeks HNSW), dengan ambang kemiripan minimum.
// Keduanya digabung dengan reciprocal rank fusion (k = 60). Tidak ada filter visibilitas di SQL:
// Row Level Security pada search_documents yang menentukan dokumen mana yang boleh dilihat (acara untuk semua,
// catatan untuk pemiliknya, rencana untuk pesertanya).

export type SearchKind = "event" | "note" | "plan";
export type SearchMode = "keyword" | "semantic" | "hybrid";

export const SEARCH_KINDS: SearchKind[] = ["event", "note", "plan"];
export const SEARCH_MODES: SearchMode[] = ["keyword", "semantic", "hybrid"];

export const DEFAULT_MIN_SIMILARITY = (() => {
  const value = Number(process.env.SEARCH_MIN_SIMILARITY ?? "0.8");
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : 0.8;
})();

export const DEFAULT_KEYWORD_WEIGHT = (() => {
  const value = Number(process.env.SEARCH_KEYWORD_WEIGHT ?? "0.1");
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : 0.1;
})();

// Konstanta k fusi peringkat (reciprocal rank fusion). Nilai umum 60 terlalu meratakan peringkat makna,
// yang skornya rapat untuk model ini; 5 dipilih dari kueri dev evaluasi (lihat tests/search-eval.mjs).
const RRF_K = (() => {
  const value = Number(process.env.SEARCH_RRF_K ?? "5");
  return Number.isInteger(value) && value >= 1 && value <= 100 ? value : 5;
})();

/** Penanda awal dan akhir kata yang cocok di potongan teks (karakter private-use, tidak pernah diketik orang). */
export const MARK_START = "";
export const MARK_END = "";

export type SearchHit = {
  kind: SearchKind;
  id: string;
  title: string;
  snippet: string;
  body?: string;
  score: number;
  similarity: number | null;
  matchedBy: ("keyword" | "semantic")[];
  startsAt: Date | null;
  endsAt: Date | null;
  location: string | null;
};

export type SearchResult = { mode: SearchMode; hits: SearchHit[] };

// Kata umum yang tidak membantu mencari. PostgreSQL tidak punya daftar stop-word bahasa Indonesia.
const STOP_WORDS = new Set(
  (
    "yang dan di ke dari untuk pada dengan dalam ini itu ada adalah atau juga akan sudah saya aku kamu anda kami " +
    "kita mereka dia apa siapa kapan dimana mana bagaimana berapa kenapa mengapa tidak bukan bisa boleh mau ingin " +
    "tolong coba cari carikan ada yg aja saja nya lah kah dong sih kok ya oleh sebagai karena jadi agar supaya " +
    "the a an and or of to in on at for with is are be what when where who how which about any some me my i you " +
    "there this that it do does can"
  ).split(" "),
);

/** Kata-kata kueri untuk to_tsquery: hanya huruf dan angka, jadi tidak ada operator tsquery yang bisa disisipkan. */
export function keywordTerms(q: string) {
  const words = q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const terms: string[] = [];
  for (const word of words) {
    if (word.length < 2 || STOP_WORDS.has(word) || terms.includes(word)) continue;
    terms.push(word);
    if (terms.length === 12) break;
  }
  return terms;
}

type HitRow = {
  kind: SearchKind;
  ref_id: string;
  title: string;
  snippet: string;
  body: string | null;
  score: number;
  similarity: number | null;
  by_keyword: boolean;
  by_semantic: boolean;
  starts_at: Date | null;
  ends_at: Date | null;
  location: string | null;
};

export type SearchOptions = {
  q: string;
  embedding: { vector: number[]; model: string } | null;
  kinds?: SearchKind[];
  limit?: number;
  mode?: SearchMode;
  min?: number;
  /** Bobot peringkat kata kunci dalam fusi (0-1); bawaan dari SEARCH_KEYWORD_WEIGHT. */
  keywordWeight?: number;
  withBody?: boolean;
};

async function prepare(client: PoolClient) {
  // Filter (RLS, jenis) diterapkan setelah pemindaian HNSW; strict_order melanjutkan pemindaian sampai
  // hasilnya cukup, dengan urutan jarak tetap benar.
  await client.query("SELECT set_config('hnsw.iterative_scan', 'strict_order', true)");
}

/**
 * Mencari dokumen yang boleh dilihat userId (null = tamu). Mode yang dipakai bisa lebih sempit dari yang
 * diminta: tanpa embedding (service embed mati) hasilnya mode keyword; tanpa kata kunci yang berguna,
 * mode semantic.
 */
export async function searchDocuments(userId: string | null, options: SearchOptions): Promise<SearchResult> {
  const requested = options.mode ?? "hybrid";
  const terms = keywordTerms(options.q);
  const useSemantic = requested !== "keyword" && options.embedding !== null;
  const useKeyword = (requested !== "semantic" || !useSemantic) && terms.length > 0;
  const mode: SearchMode = useSemantic && useKeyword ? "hybrid" : useSemantic ? "semantic" : "keyword";
  countSearch(mode);
  if (!useSemantic && !useKeyword) return { mode, hits: [] };

  const kinds = options.kinds?.length ? options.kinds : SEARCH_KINDS;
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);
  const values: unknown[] = [kinds, limit];
  const ctes: string[] = [];
  const parts: string[] = [];

  if (useSemantic && options.embedding) {
    values.push(
      JSON.stringify(options.embedding.vector),
      options.embedding.model,
      options.min ?? DEFAULT_MIN_SIMILARITY,
    );
    const [v, m, min] = [values.length - 2, values.length - 1, values.length];
    ctes.push(`sem AS MATERIALIZED (
        SELECT id, embedding <=> $${v}::vector AS dist
        FROM search_documents
        WHERE embedding IS NOT NULL AND embedding_model = $${m} AND kind = ANY ($1::text[])
        ORDER BY embedding <=> $${v}::vector
        LIMIT 30)`);
    ctes.push(`sem_r AS (
        SELECT id, 1 - dist AS similarity, row_number() OVER (ORDER BY dist) AS r
        FROM sem WHERE 1 - dist >= $${min})`);
    parts.push("SELECT id, r, 1.0::float8 AS w FROM sem_r");
  } else {
    ctes.push("sem_r AS (SELECT NULL::uuid AS id, NULL::float8 AS similarity, NULL::bigint AS r WHERE false)");
  }

  values.push(terms.length ? terms.join(" | ") : "");
  const tq = values.length;
  if (useKeyword) {
    ctes.push(`kw AS (
        SELECT id, r FROM (
          SELECT d.id, row_number() OVER (ORDER BY ts_rank_cd(d.tsv, q) DESC, d.updated_at DESC) AS r
          FROM search_documents d, to_tsquery('indonesian', $${tq}) q
          WHERE d.tsv @@ q AND d.kind = ANY ($1::text[])) k
        WHERE r <= 30)`);
    values.push(options.keywordWeight ?? DEFAULT_KEYWORD_WEIGHT);
    parts.push(`SELECT id, r, $${values.length}::float8 AS w FROM kw`);
  } else {
    ctes.push("kw AS (SELECT NULL::uuid AS id, NULL::bigint AS r WHERE false)");
  }

  ctes.push(`fused AS (
      SELECT id, sum(w / (${RRF_K} + r))::float8 AS score
      FROM (${parts.join(" UNION ALL ")}) u
      GROUP BY id)`);

  const snippet = `CASE WHEN $${tq} <> '' THEN ts_headline('indonesian', d.body, to_tsquery('indonesian', $${tq}),
      'StartSel=' || chr(57344) || ', StopSel=' || chr(57345) || ', MaxWords=28, MinWords=12, MaxFragments=1')
    ELSE left(d.body, 220) END`;

  const sql = `WITH ${ctes.join(",\n    ")}
    SELECT d.kind, d.ref_id, d.title, ${snippet} AS snippet,
           ${options.withBody ? "d.body" : "NULL::text"} AS body,
           f.score, s.similarity, k.id IS NOT NULL AS by_keyword, s.id IS NOT NULL AS by_semantic,
           e.starts_at, e.ends_at, e.location
    FROM fused f
    JOIN search_documents d ON d.id = f.id
    LEFT JOIN sem_r s ON s.id = f.id
    LEFT JOIN kw k ON k.id = f.id
    LEFT JOIN events e ON d.kind = 'event' AND e.id = d.ref_id
    ORDER BY f.score DESC, d.updated_at DESC
    LIMIT $2`;

  const rows = await withUser(userId, async (client) => {
    await prepare(client);
    return (await client.query<HitRow>(sql, values)).rows;
  });

  return {
    mode,
    hits: rows.map((row) => ({
      kind: row.kind,
      id: row.ref_id,
      title: row.title,
      snippet: row.snippet,
      ...(options.withBody ? { body: row.body ?? "" } : {}),
      score: row.score,
      similarity: row.similarity,
      matchedBy: [...(row.by_keyword ? ["keyword" as const] : []), ...(row.by_semantic ? ["semantic" as const] : [])],
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      location: row.location,
    })),
  };
}

export type SimilarEvent = {
  id: string;
  title: string;
  host: string;
  location: string;
  startsAt: Date;
  endsAt: Date;
  similarity: number;
};

/** Acara mendatang yang paling mirip maknanya dengan satu acara (dari embedding yang sudah tersimpan). */
export async function similarEvents(eventId: string, limit = 3, min = DEFAULT_MIN_SIMILARITY) {
  return withUser(null, async (client) => {
    await prepare(client);
    const { rows } = await client.query<{
      id: string;
      title: string;
      host: string;
      location: string;
      starts_at: Date;
      ends_at: Date;
      similarity: number;
    }>(
      `SELECT e.id, e.title, e.host, e.location, e.starts_at, e.ends_at, n.similarity
       FROM search_documents src
       CROSS JOIN LATERAL (
         SELECT d.ref_id, 1 - (d.embedding <=> src.embedding) AS similarity
         FROM search_documents d
         WHERE d.kind = 'event' AND d.embedding IS NOT NULL AND d.embedding_model = src.embedding_model
           AND d.ref_id <> src.ref_id
         ORDER BY d.embedding <=> src.embedding
         LIMIT 20) n
       JOIN events e ON e.id = n.ref_id
       WHERE src.kind = 'event' AND src.ref_id = $1 AND src.embedding IS NOT NULL
         AND e.ends_at > now() AND n.similarity >= $3
       ORDER BY n.similarity DESC
       LIMIT $2`,
      [eventId, limit, min],
    );
    return rows.map<SimilarEvent>((row) => ({
      id: row.id,
      title: row.title,
      host: row.host,
      location: row.location,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      similarity: row.similarity,
    }));
  });
}
