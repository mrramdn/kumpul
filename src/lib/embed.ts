import { log } from "./log";
import { countEmbedFailure, observeEmbed } from "./metrics";

// Klien untuk service embed (teks menjadi vektor 384 dimensi). Service ini berjalan di jaringan internal,
// jadi teks pengguna tidak pernah dikirim ke luar server untuk dibuat embedding-nya.
// Kalau service embed mati atau lambat, fungsi di sini mengembalikan null dan pencarian jatuh ke kata kunci.

const EMBED_URL = process.env.EMBED_URL ?? "http://127.0.0.1:8082";
const DIMENSIONS = 384;

export type QueryEmbedding = { vector: number[]; model: string };

let lastFailureLog = 0;

function logFailure(error: unknown) {
  const now = Date.now();
  if (now - lastFailureLog < 60_000) return;
  lastFailureLog = now;
  log("warn", "service embed tidak dapat dipakai, pencarian memakai kata kunci", {
    error: error instanceof Error ? error.message : String(error),
  });
}

/** Embedding untuk satu kueri pencarian (paling banyak 200 karakter). null bila service tidak tersedia. */
export async function embedQuery(text: string): Promise<QueryEmbedding | null> {
  const startedAt = performance.now();
  try {
    const response = await fetch(`${EMBED_URL}/embed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texts: [text.slice(0, 200)], kind: "query" }),
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = (await response.json()) as { model?: unknown; vectors?: unknown };
    const vector = Array.isArray(payload.vectors) ? payload.vectors[0] : undefined;
    if (
      typeof payload.model !== "string" ||
      !Array.isArray(vector) ||
      vector.length !== DIMENSIONS ||
      !vector.every((value) => typeof value === "number" && Number.isFinite(value))
    ) {
      throw new Error("jawaban service embed tidak valid");
    }
    return { vector: vector as number[], model: payload.model };
  } catch (error) {
    logFailure(error);
    countEmbedFailure();
    return null;
  } finally {
    observeEmbed((performance.now() - startedAt) / 1000);
  }
}

export type EmbedStatus = { status: "up" | "down"; backlog: number | null };

let cachedStatus: { at: number; value: EmbedStatus } | undefined;

/** Status service embed untuk /api/health, disimpan 5 detik supaya healthcheck tidak membebani. */
export async function embedStatus(): Promise<EmbedStatus> {
  if (cachedStatus && Date.now() - cachedStatus.at < 5000) return cachedStatus.value;
  let value: EmbedStatus;
  try {
    const response = await fetch(`${EMBED_URL}/health`, { signal: AbortSignal.timeout(500) });
    const payload = (await response.json()) as { backlog?: unknown };
    value = {
      status: response.ok ? "up" : "down",
      backlog: typeof payload.backlog === "number" ? payload.backlog : null,
    };
  } catch {
    value = { status: "down", backlog: null };
  }
  cachedStatus = { at: Date.now(), value };
  return value;
}
