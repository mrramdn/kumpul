import http from "node:http";
import { performance } from "node:perf_hooks";
import { Counter, Gauge, Histogram, collectDefaultMetrics, register } from "@prometheus-io/client";
import { startIndexer } from "./indexer.mjs";
import { MODEL_NAME, POOLING, THREADS, embed, loadModel } from "./model.mjs";

const HOST = "0.0.0.0";
const parsedPort = Number.parseInt(process.env.PORT ?? "8080", 10);
const PORT = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 8080;

const MAX_BODY_BYTES = 64 * 1024;
const MAX_TEXTS = 16;
const MAX_TEXT_CHARS = 2000;
const SHUTDOWN_TIMEOUT_MS = 10_000;

function log(level, msg, fields = {}) {
  console.log(JSON.stringify({ time: new Date().toISOString(), level, msg, ...fields }));
}

// Metrik Prometheus untuk layanan embedding dan indexer latar belakang.
collectDefaultMetrics();

const metrics = {
  requestsTotal: new Counter({
    name: "embed_requests_total",
    help: "Jumlah permintaan ke endpoint /embed berdasarkan jenis dan status HTTP",
    labelNames: ["kind", "status"],
  }),
  inferenceSeconds: new Histogram({
    name: "embed_inference_seconds",
    help: "Durasi inferensi model embedding dalam detik",
    labelNames: ["source"],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  }),
  queueDepth: new Gauge({
    name: "embed_queue_depth",
    help: "Jumlah pekerjaan embedding yang menunggu di antrean",
  }),
  indexedTotal: new Counter({
    name: "embed_indexed_total",
    help: "Jumlah dokumen yang berhasil diberi vektor oleh indexer",
  }),
  indexBacklog: new Gauge({
    name: "embed_index_backlog",
    help: "Jumlah dokumen yang belum memiliki vektor untuk model aktif",
  }),
  indexFailuresTotal: new Counter({
    name: "embed_index_failures_total",
    help: "Jumlah dokumen yang dilewati setelah gagal diindeks tiga kali",
  }),
};

// Antrean dua jalur: satu inferensi sekaligus, permintaan query selalu didahulukan dari indexer.
const queryQueue = [];
const indexQueue = [];
let running = false;
let accepting = true;
let currentJobPromise = null;

function queueDepth() {
  return queryQueue.length + indexQueue.length;
}

function updateQueueDepth() {
  metrics.queueDepth.set(queueDepth());
}

function enqueue(lane, task) {
  if (!accepting) {
    const error = new Error("Layanan sedang berhenti");
    error.code = "SHUTTING_DOWN";
    return Promise.reject(error);
  }
  return new Promise((resolve, reject) => {
    const queue = lane === "query" ? queryQueue : indexQueue;
    queue.push({ task, resolve, reject });
    updateQueueDepth();
    drainQueue();
  });
}

function drainQueue() {
  if (running) {
    return;
  }
  const next = queryQueue.shift() ?? indexQueue.shift();
  if (!next) {
    return;
  }
  running = true;
  updateQueueDepth();
  currentJobPromise = Promise.resolve()
    .then(() => next.task())
    .then(
      (result) => next.resolve(result),
      (error) => next.reject(error),
    )
    .finally(() => {
      running = false;
      currentJobPromise = null;
      if (accepting) {
        drainQueue();
      }
    });
}

async function runInference(source, texts, kind) {
  const start = performance.now();
  const vectors = await embed(texts, kind);
  const elapsedMs = performance.now() - start;
  metrics.inferenceSeconds.observe({ source }, elapsedMs / 1000);
  return { vectors, ms: Math.round(elapsedMs) };
}

function embedPassage(text) {
  return enqueue("index", async () => {
    const { vectors } = await runInference("index", [text], "passage");
    return vectors[0];
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

// Membaca body permintaan dengan batas ukuran 64 KB.
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    req.on("data", (chunk) => {
      if (settled) {
        return;
      }
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        settled = true;
        const error = new Error("Ukuran body melebihi batas 64 KB");
        error.statusCode = 413;
        req.resume();
        reject(error);
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (settled) {
        return;
      }
      settled = true;
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(JSON.parse(raw));
      } catch {
        const error = new Error("Body bukan JSON yang valid");
        error.statusCode = 400;
        reject(error);
      }
    });

    req.on("error", (error) => {
      if (settled) {
        return;
      }
      settled = true;
      reject(error);
    });
  });
}

let ready = false;
let shuttingDown = false;
let indexer = null;

async function handleEmbed(req, res) {
  if (!ready || shuttingDown) {
    metrics.requestsTotal.inc({ kind: "unknown", status: "503" });
    sendJson(res, 503, { error: shuttingDown ? "Layanan sedang berhenti" : "Model sedang dimuat" });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    const statusCode = error?.statusCode === 413 ? 413 : 400;
    metrics.requestsTotal.inc({ kind: "unknown", status: String(statusCode) });
    sendJson(res, statusCode, { error: error instanceof Error ? error.message : "Permintaan tidak valid" });
    return;
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    metrics.requestsTotal.inc({ kind: "unknown", status: "400" });
    sendJson(res, 400, { error: "Body harus berupa objek JSON" });
    return;
  }

  const { texts, kind } = body;
  if (kind !== "query" && kind !== "passage") {
    metrics.requestsTotal.inc({ kind: "unknown", status: "400" });
    sendJson(res, 400, { error: "Field 'kind' harus bernilai 'query' atau 'passage'" });
    return;
  }

  if (
    !Array.isArray(texts) ||
    texts.length < 1 ||
    texts.length > MAX_TEXTS ||
    !texts.every((item) => typeof item === "string")
  ) {
    metrics.requestsTotal.inc({ kind, status: "400" });
    sendJson(res, 400, { error: "Field 'texts' harus berupa array 1 sampai 16 string" });
    return;
  }

  const trimmed = texts.map((item) => item.slice(0, MAX_TEXT_CHARS));

  try {
    const { vectors, ms } = await enqueue("query", () => runInference("query", trimmed, kind));
    metrics.requestsTotal.inc({ kind, status: "200" });
    sendJson(res, 200, { model: MODEL_NAME, vectors, ms });
  } catch (error) {
    if (error?.code === "SHUTTING_DOWN") {
      metrics.requestsTotal.inc({ kind, status: "503" });
      sendJson(res, 503, { error: "Layanan sedang berhenti" });
      return;
    }
    metrics.requestsTotal.inc({ kind, status: "500" });
    log("error", "gagal memproses permintaan embedding", {
      kind,
      count: trimmed.length,
      error: error instanceof Error ? error.message : String(error),
    });
    sendJson(res, 500, { error: "Gagal menghasilkan vektor embedding" });
  }
}

function handleHealth(res) {
  const ok = ready && !shuttingDown;
  sendJson(res, ok ? 200 : 503, {
    status: ok ? "ok" : "loading",
    model: MODEL_NAME,
    backlog: indexer ? indexer.backlog() : null,
    queue: queueDepth(),
  });
}

async function handleMetrics(res) {
  const output = await register.metrics();
  res.writeHead(200, {
    "content-type": register.contentType,
    "content-length": Buffer.byteLength(output),
  });
  res.end(output);
}

const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url ?? "/", "http://localhost").pathname;

    if (pathname === "/embed") {
      if (req.method !== "POST") {
        sendJson(res, 405, { error: "Metode tidak diizinkan" });
        return;
      }
      await handleEmbed(req, res);
      return;
    }

    if (pathname === "/health") {
      if (req.method !== "GET") {
        sendJson(res, 405, { error: "Metode tidak diizinkan" });
        return;
      }
      handleHealth(res);
      return;
    }

    if (pathname === "/metrics") {
      if (req.method !== "GET") {
        sendJson(res, 405, { error: "Metode tidak diizinkan" });
        return;
      }
      await handleMetrics(res);
      return;
    }

    sendJson(res, 404, { error: "Endpoint tidak ditemukan" });
  } catch (error) {
    log("error", "kesalahan tak terduga saat menangani permintaan", {
      error: error instanceof Error ? error.message : String(error),
    });
    if (!res.headersSent) {
      sendJson(res, 500, { error: "Kesalahan internal server" });
    }
  }
});

// Penghentian tertib: berhenti menerima tugas baru, selesaikan pekerjaan aktif, lalu tutup server dan pool.
async function shutdown(signal) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  accepting = false;
  log("info", "menerima sinyal berhenti", { signal });

  const forceTimer = setTimeout(() => {
    log("error", "batas waktu berhenti terlampaui, keluar paksa");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceTimer.unref();

  const shutdownError = new Error("Layanan sedang berhenti");
  shutdownError.code = "SHUTTING_DOWN";
  while (queryQueue.length > 0) {
    queryQueue.shift().reject(shutdownError);
  }
  while (indexQueue.length > 0) {
    indexQueue.shift().reject(shutdownError);
  }
  updateQueueDepth();

  const serverClosePromise = new Promise((resolve) => {
    server.close(() => resolve());
  });
  server.closeIdleConnections?.();

  try {
    if (currentJobPromise) {
      await currentJobPromise;
    }
    if (indexer) {
      await indexer.stop();
    }
    await serverClosePromise;
  } catch (error) {
    log("error", "kesalahan saat menghentikan layanan", {
      error: error instanceof Error ? error.message : String(error),
    });
  }

  clearTimeout(forceTimer);
  log("info", "layanan berhenti");
  process.exit(0);
}

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

server.listen(PORT, HOST, () => {
  log("info", "server embed mulai mendengarkan", {
    host: HOST,
    port: PORT,
    model: MODEL_NAME,
    pooling: POOLING,
    threads: THREADS,
  });
});

// Muat model setelah server aktif agar /health langsung menjawab 503 saat pemuatan berlangsung.
try {
  const start = performance.now();
  await loadModel();
  if (!shuttingDown) {
    ready = true;
    log("info", "model embedding siap", {
      model: MODEL_NAME,
      ms: Math.round(performance.now() - start),
    });
    indexer = startIndexer({ embedPassage, metrics, log });
  }
} catch (error) {
  log("error", "gagal memuat model embedding", {
    model: MODEL_NAME,
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
}
