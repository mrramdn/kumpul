import diagnostics_channel from "node:diagnostics_channel";
import http, { type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { Counter, Gauge, Histogram, collectDefaultMetrics, register } from "@prometheus-io/client";
import { log } from "./lib/log";
import { normaliseRoute, type AppMetrics, type PoolStats } from "./lib/metrics";

interface HttpRequestStartMessage {
  request: IncomingMessage;
  response: ServerResponse;
  socket: Socket;
  server: Server;
}

const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

function normaliseMethod(method: string | undefined): string {
  if (!method) return "OTHER";
  const upper = method.toUpperCase();
  return ALLOWED_METHODS.has(upper) ? upper : "OTHER";
}

function parseMetricsPort(): number {
  const raw = process.env.METRICS_PORT;
  if (!raw) return 9464;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : 9464;
}

const globalForMetrics = globalThis as typeof globalThis & {
  kumpulInstrumentationStarted?: boolean;
  kumpulMetrics?: AppMetrics;
  kumpulMetricsPool?: PoolStats;
};

function startInstrumentation() {
  // Penjaga agar metrik, listener channel, dan server HTTP hanya dibuat sekali per proses Node.
  if (globalForMetrics.kumpulInstrumentationStarted) return;
  globalForMetrics.kumpulInstrumentationStarted = true;

  collectDefaultMetrics();

  const httpRequestsTotal = new Counter({
    name: "http_requests_total",
    help: "Total HTTP requests",
    labelNames: ["method", "route", "status"] as const,
  });

  const httpRequestDurationSeconds = new Histogram({
    name: "http_request_duration_seconds",
    help: "HTTP request duration in seconds",
    labelNames: ["method", "route", "status"] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120],
  });

  const httpRequestsInFlight = new Gauge({
    name: "http_requests_in_flight",
    help: "Number of HTTP requests currently in flight",
  });

  const dbQueryDurationSeconds = new Histogram({
    name: "kumpul_db_query_duration_seconds",
    help: "PostgreSQL query and transaction duration in seconds",
    labelNames: ["op"] as const,
    buckets: [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  });

  new Gauge({
    name: "kumpul_db_pool_connections",
    help: "Current PostgreSQL pool connections by state",
    labelNames: ["state"] as const,
    collect() {
      const pool = globalForMetrics.kumpulMetricsPool;
      if (!pool) return;
      this.set({ state: "total" }, pool.totalCount);
      this.set({ state: "idle" }, pool.idleCount);
      this.set({ state: "waiting" }, pool.waitingCount);
    },
  });

  const searchRequestsTotal = new Counter({
    name: "kumpul_search_requests_total",
    help: "Total search requests by mode",
    labelNames: ["mode"] as const,
  });

  const embedRequestDurationSeconds = new Histogram({
    name: "kumpul_embed_request_duration_seconds",
    help: "Embedding service request duration in seconds",
    buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  });

  const embedFailuresTotal = new Counter({
    name: "kumpul_embed_failures_total",
    help: "Total failed embedding requests",
  });

  const aiRequestsTotal = new Counter({
    name: "kumpul_ai_requests_total",
    help: "Total AI requests by kind and outcome",
    labelNames: ["kind", "outcome"] as const,
  });

  const aiTokensTotal = new Counter({
    name: "kumpul_ai_tokens_total",
    help: "Total AI tokens consumed by model and type",
    labelNames: ["model", "type"] as const,
  });

  const aiTimeToFirstTokenSeconds = new Histogram({
    name: "kumpul_ai_time_to_first_token_seconds",
    help: "Time to first token for AI responses in seconds",
    buckets: [0.25, 0.5, 1, 2, 3, 5, 8, 13, 20, 30],
  });

  globalForMetrics.kumpulMetrics = {
    dbQueryDurationSeconds,
    searchRequestsTotal,
    embedRequestDurationSeconds,
    embedFailuresTotal,
    aiRequestsTotal,
    aiTokensTotal,
    aiTimeToFirstTokenSeconds,
  };

  // Server metrik terpisah hanya melayani GET /metrics pada port internal.
  const metricsServer = http.createServer((req, res) => {
    const pathname = (req.url ?? "/").split("?")[0];
    if (req.method !== "GET" || pathname !== "/metrics") {
      res.statusCode = 404;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("Not Found\n");
      return;
    }

    register
      .metrics()
      .then((body) => {
        res.statusCode = 200;
        res.setHeader("Content-Type", register.contentType);
        res.end(body);
      })
      .catch((error: unknown) => {
        log("error", "gagal mengumpulkan metrik", {
          error: error instanceof Error ? error.message : String(error),
        });
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader("Content-Type", "text/plain; charset=utf-8");
        }
        res.end("Internal Server Error\n");
      });
  });

  const port = parseMetricsPort();
  let listenErrorLogged = false;
  metricsServer.on("error", (error: NodeJS.ErrnoException) => {
    if (listenErrorLogged) return;
    listenErrorLogged = true;
    log("warn", "server metrik gagal dimulai", {
      port,
      code: error.code,
      error: error.message,
    });
  });

  metricsServer.listen(port, "0.0.0.0", () => {
    log("info", "server metrik aktif", { host: "0.0.0.0", port });
  });
  // Jangan menahan proses Node tetap hidup (misalnya saat shutdown atau proses build).
  metricsServer.unref();

  // Mengukur seluruh request HTTP pada server utama tanpa menyentuh server metrik sendiri.
  diagnostics_channel.subscribe("http.server.request.start", (rawMessage) => {
    const message = rawMessage as HttpRequestStartMessage;
    if (message.server === metricsServer) return;

    const startedAt = performance.now();
    httpRequestsInFlight.inc();

    message.response.once("close", () => {
      const durationSeconds = Math.max(0, (performance.now() - startedAt) / 1000);
      httpRequestsInFlight.dec();

      const status = message.response.statusCode;
      const method = normaliseMethod(message.request.method);
      const route = status === 404 ? "not_found" : normaliseRoute(message.request.url ?? "/");
      const labels = { method, route, status: String(status) };

      httpRequestsTotal.inc(labels);
      httpRequestDurationSeconds.observe(labels, durationSeconds);
    });
  });
}

startInstrumentation();
