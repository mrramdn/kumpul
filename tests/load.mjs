// Skrip beban steady (open-model) untuk Kumpul. Tanpa dependensi, butuh Node 22+.
//   BASE_URL=http://localhost:3000 node tests/load.mjs [--duration 120] [--rate 5]

const BASE_URL = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const MAX_CONCURRENCY = 50;
const REQUEST_TIMEOUT_MS = 30_000;

const SEARCH_QUERIES = [
  "futsal",
  "buku",
  "kerja bakti",
  "memasak",
  "papan",
  "lari pagi",
  "kopi",
];

function parseNumericFlag(name, fallback) {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === `--${name}` && i + 1 < args.length) {
      const parsed = Number(args[i + 1]);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`Nilai --${name} harus angka positif: ${args[i + 1]}`);
      }
      return parsed;
    }
    if (arg.startsWith(`--${name}=`)) {
      const raw = arg.slice(name.length + 3);
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`Nilai --${name} harus angka positif: ${raw}`);
      }
      return parsed;
    }
  }
  return fallback;
}

const DURATION_S = parseNumericFlag("duration", 120);
const RATE = parseNumericFlag("rate", 5);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[index] * 100) / 100;
}

function isChallengeResponse(res, body) {
  if (res.headers.has("cf-mitigated")) return true;
  return res.status === 403 && body.includes("/cdn-cgi/challenge-platform");
}

// Ambil id acara pertama dari /api/events untuk target halaman detail acara.
async function fetchFirstEventId() {
  try {
    const res = await fetch(`${BASE_URL}/api/events`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const payload = await res.json();
    const list = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload) ? payload : [];
    const first = list.find((item) => typeof item?.id === "string" && item.id.length > 0);
    return first ? first.id : null;
  } catch {
    return null;
  }
}

// Pilih target berdasarkan bobot: / 30%, /api/events 25%, /acara/<id> 20%, /api/search 15%, /cari 10%.
function pickTarget(eventId, queryCursor) {
  const r = Math.random();
  const q = SEARCH_QUERIES[queryCursor % SEARCH_QUERIES.length];
  const encoded = encodeURIComponent(q);

  if (r < 0.30) {
    return { key: "/", path: "/" };
  }
  if (r < 0.55) {
    return { key: "/api/events", path: "/api/events" };
  }
  if (r < 0.75) {
    if (eventId) {
      return { key: `/acara/${eventId}`, path: `/acara/${eventId}` };
    }
    return { key: "/", path: "/" };
  }
  if (r < 0.90) {
    return { key: "/api/search", path: `/api/search?q=${encoded}` };
  }
  return { key: "/cari", path: `/cari?q=${encoded}` };
}

const eventId = await fetchFirstEventId();
if (!eventId) {
  console.error("Peringatan: gagal mengambil id acara dari /api/events; porsi /acara/<id> dialihkan ke /.");
}

let sent = 0;
let ok = 0;
let errors = 0;
let challenged = 0;
let inFlight = 0;
let queryCursor = 0;
const latencies = [];
const pathCounts = Object.create(null);
const pending = new Set();

function recordPath(key) {
  pathCounts[key] = (pathCounts[key] ?? 0) + 1;
}

function sendOne(target) {
  sent += 1;
  inFlight += 1;
  recordPath(target.key);

  const startedAt = performance.now();
  const task = (async () => {
    try {
      const res = await fetch(`${BASE_URL}${target.path}`, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const body = await res.text();
      latencies.push(performance.now() - startedAt);

      if (isChallengeResponse(res, body)) {
        challenged += 1;
      } else if (res.status >= 500) {
        errors += 1;
      } else if (res.status >= 200 && res.status < 400) {
        ok += 1;
      }
    } catch {
      latencies.push(performance.now() - startedAt);
      errors += 1;
    } finally {
      inFlight -= 1;
    }
  })();

  pending.add(task);
  task.finally(() => pending.delete(task));
}

// Mulai penjadwalan open-model: satu permintaan setiap 1/rate detik tanpa menunggu permintaan sebelumnya.
const startEpochMs = Date.now();
const startIso = new Date(startEpochMs).toISOString();
const startMono = performance.now();
const durationMs = DURATION_S * 1000;
const intervalMs = 1000 / RATE;

for (let tick = 0; ; tick += 1) {
  const scheduledOffset = tick * intervalMs;
  if (scheduledOffset >= durationMs) break;

  const waitMs = startMono + scheduledOffset - performance.now();
  if (waitMs > 0) {
    await sleep(waitMs);
  }
  if (performance.now() - startMono >= durationMs) break;

  if (inFlight < MAX_CONCURRENCY) {
    const target = pickTarget(eventId, queryCursor);
    queryCursor += 1;
    sendOne(target);
  }
}

// Tunggu semua permintaan yang masih berjalan selesai sebelum menghitung ringkasan.
await Promise.all(pending);

const endEpochMs = Date.now();
const endIso = new Date(endEpochMs).toISOString();

const sortedLatencies = latencies.slice().sort((a, b) => a - b);
const p50 = percentile(sortedLatencies, 50);
const p95 = percentile(sortedLatencies, 95);
const p99 = percentile(sortedLatencies, 99);

const summary = {
  baseUrl: BASE_URL,
  durationSeconds: DURATION_S,
  rate: RATE,
  startIso,
  endIso,
  startMs: startEpochMs,
  endMs: endEpochMs,
  sent,
  ok,
  errors,
  challenged,
  latencyMs: { p50, p95, p99 },
  paths: pathCounts,
};

console.log(`Target       : ${BASE_URL} (${DURATION_S}s @ ${RATE} req/s)`);
console.log(`Mulai        : ${startIso} (${startEpochMs})`);
console.log(`Selesai      : ${endIso} (${endEpochMs})`);
console.log(`Permintaan   : sent=${sent} ok=${ok} errors=${errors} challenged=${challenged}`);
console.log(`Latensi (ms) : p50=${p50} p95=${p95} p99=${p99}`);
console.log("Per path     :");
for (const [key, count] of Object.entries(pathCounts)) {
  console.log(`  ${key}: ${count}`);
}
console.log(JSON.stringify(summary));

const errorRatio = sent > 0 ? errors / sent : 1;
const challengedRatio = sent > 0 ? challenged / sent : 0;
if (errorRatio > 0.01 || challengedRatio > 0.01) {
  process.exit(1);
}
