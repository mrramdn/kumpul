export type DbOp = "query" | "transaction";
export type SearchMode = "keyword" | "semantic" | "hybrid";
export type AiKind = "ask" | "draft";
export type AiOutcome = "ok" | "refused" | "truncated" | "error" | "quota" | "no_match" | "unavailable" | "aborted";

export interface PoolStats {
  readonly totalCount: number;
  readonly idleCount: number;
  readonly waitingCount: number;
}

export interface AppMetrics {
  dbQueryDurationSeconds: { observe(labels: { op: DbOp }, value: number): void };
  searchRequestsTotal: { inc(labels: { mode: SearchMode }, value?: number): void };
  embedRequestDurationSeconds: { observe(value: number): void };
  embedFailuresTotal: { inc(value?: number): void };
  aiRequestsTotal: { inc(labels: { kind: AiKind; outcome: AiOutcome }, value?: number): void };
  aiTokensTotal: { inc(labels: { model: string; type: "input" | "output" }, value?: number): void };
  aiTimeToFirstTokenSeconds: { observe(value: number): void };
}

// Disimpan di globalThis agar file ini tetap bebas dependensi dan aman diimpor di test atau edge runtime.
const globalForMetrics = globalThis as typeof globalThis & {
  kumpulMetrics?: AppMetrics;
  kumpulMetricsPool?: PoolStats;
};

const MAX_ROUTES = 200;
const seenRoutes = new Set<string>();

// Ekstensi berkas statis umum; .json sengaja dikecualikan agar /api/openapi.json tetap dikenali.
const STATIC_FILE_RE = /\.(?:ico|png|jpe?g|gif|webp|avif|svg|txt|webmanifest|xml|css|js|mjs|map|woff2?|ttf|eot|otf)$/i;
const ID_SEGMENT_RE = /^(?:[0-9a-f-]{20,}|\d+)$/i;

/**
 * Menormalkan path URL menjadi label route berdaya kardinalitas rendah untuk metrik HTTP.
 * Jumlah nilai route unik dibatasi maksimal 200; sisanya dikelompokkan ke "other".
 */
export function normaliseRoute(path: string): string {
  const queryIndex = path.indexOf("?");
  let clean = queryIndex === -1 ? path : path.slice(0, queryIndex);
  if (!clean.startsWith("/")) {
    clean = `/${clean}`;
  }
  if (clean.length > 1) {
    clean = clean.replace(/\/+$/, "") || "/";
  }

  let route: string;
  if (clean === "/_next/static" || clean.startsWith("/_next/static/")) {
    route = "/_next/static";
  } else if (clean === "/_next/image" || clean.startsWith("/_next/image/")) {
    route = "/_next/image";
  } else if (clean === "/_next" || clean.startsWith("/_next/")) {
    route = "/_next";
  } else if (STATIC_FILE_RE.test(clean)) {
    route = "/static";
  } else {
    route = clean
      .split("/")
      .map((segment) => (ID_SEGMENT_RE.test(segment) ? ":id" : segment))
      .join("/");
  }

  if (seenRoutes.has(route)) {
    return route;
  }
  if (seenRoutes.size >= MAX_ROUTES) {
    return "other";
  }
  seenRoutes.add(route);
  return route;
}

export function registerPool(pool: PoolStats): void {
  globalForMetrics.kumpulMetricsPool = pool;
}

export function observeDb(op: DbOp, seconds: number): void {
  const metrics = globalForMetrics.kumpulMetrics;
  if (!metrics || !Number.isFinite(seconds) || seconds < 0) return;
  metrics.dbQueryDurationSeconds.observe({ op }, seconds);
}

export function countSearch(mode: SearchMode): void {
  globalForMetrics.kumpulMetrics?.searchRequestsTotal.inc({ mode });
}

export function observeEmbed(seconds: number): void {
  const metrics = globalForMetrics.kumpulMetrics;
  if (!metrics || !Number.isFinite(seconds) || seconds < 0) return;
  metrics.embedRequestDurationSeconds.observe(seconds);
}

export function countEmbedFailure(): void {
  globalForMetrics.kumpulMetrics?.embedFailuresTotal.inc();
}

export function countAi(kind: AiKind, outcome: AiOutcome): void {
  globalForMetrics.kumpulMetrics?.aiRequestsTotal.inc({ kind, outcome });
}

export function countAiTokens(model: string, input: number, output: number): void {
  const metrics = globalForMetrics.kumpulMetrics;
  if (!metrics) return;
  if (Number.isFinite(input) && input > 0) {
    metrics.aiTokensTotal.inc({ model, type: "input" }, input);
  }
  if (Number.isFinite(output) && output > 0) {
    metrics.aiTokensTotal.inc({ model, type: "output" }, output);
  }
}

export function observeAiFirstToken(seconds: number): void {
  const metrics = globalForMetrics.kumpulMetrics;
  if (!metrics || !Number.isFinite(seconds) || seconds < 0) return;
  metrics.aiTimeToFirstTokenSeconds.observe(seconds);
}
