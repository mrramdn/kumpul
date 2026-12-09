// Evaluasi pencarian: kata kunci, makna, dan gabungan, pada korpus sintetis tests/search-eval.json.
// Membuat akun sendiri, memasukkan dokumen lewat API, menunggu semua terindeks, menjalankan setiap kueri
// di tiga mode, lalu menghapus akunnya. Peringkat dihitung hanya atas dokumen korpus ini (dokumen lain di
// database diabaikan), supaya hasilnya tidak bergantung pada isi database.
//   BASE_URL=http://localhost:3000 node tests/search-eval.mjs [--split dev|test|all] [--min 0.8,0.81,...]
import { createHash } from "node:crypto";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const SPLIT = arg("split", "test");
const MINS = arg("min", "").split(",").filter(Boolean).map(Number);
const FILE = new URL("./search-eval.json", import.meta.url);
const raw = readFileSync(FILE);
const corpus = JSON.parse(raw);
const KWS = arg("kw", "").split(",").filter(Boolean).map(Number);
const RUN = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

let cookie = "";
async function call(method, path, body) {
  const response = await fetch(BASE_URL + path, {
    method,
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  for (const line of response.headers.getSetCookie()) {
    const [name, value] = line.split(";")[0].split("=");
    if (name === "kumpul_session" && value) cookie = `${name}=${value}`;
  }
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

function wib(days, hour) {
  const date = new Date(Date.now() + days * 86_400_000 + 7 * 3_600_000).toISOString().slice(0, 10);
  return `${date}T${String(hour).padStart(2, "0")}:00`;
}

const password = `eval-${RUN}`;
const email = `eval-${RUN}@example.test`;
const signup = await call("POST", "/api/users", { name: "Evaluasi Pencarian", email, password });
if (signup.status !== 201) throw new Error(`daftar gagal: ${signup.status}`);
await call("POST", "/api/session", { email, password });

const idOf = new Map();
const keyOf = new Map();
try {
  for (const doc of corpus.documents) {
    let res;
    if (doc.kind === "event") {
      const start = 8 + ((doc.startsInDays ?? 0) % 10);
      res = await call("POST", "/api/events", {
        title: doc.title,
        host: doc.host,
        location: doc.location,
        description: doc.description,
        startsAt: wib(Math.max(doc.startsInDays ?? 7, 1), start),
        endsAt: wib(Math.max(doc.startsInDays ?? 7, 1), start + (doc.durationHours ?? 2)),
        capacity: doc.capacity ?? null,
      });
    } else {
      res = await call("POST", "/api/notes", { title: doc.title, body: doc.body });
    }
    if (res.status !== 201) throw new Error(`gagal membuat ${doc.key}: ${res.status} ${JSON.stringify(res.body)}`);
    idOf.set(doc.key, res.body.data.id);
    keyOf.set(res.body.data.id, doc.key);
  }

  // Status backlog di /api/health di-cache beberapa detik: tunggu sampai nol dua kali berturut-turut
  // dengan jeda, lalu pastikan dokumen terakhir sudah bisa ditemukan lewat makna.
  const last = corpus.documents.at(-1);
  for (let i = 0, zero = 0; zero < 2; i++) {
    if (i > 300) throw new Error("indeks tidak selesai dalam 10 menit");
    await new Promise((r) => setTimeout(r, 2000));
    zero = (await call("GET", "/api/health")).body.embeddingBacklog === 0 ? zero + 1 : 0;
  }
  for (let i = 0; ; i++) {
    const res = await call("GET", `/api/search?${new URLSearchParams({ q: last.title, mode: "semantic", min: "0" })}`);
    if (res.body.data.hits.some((h) => h.id === idOf.get(last.key))) break;
    if (i > 60) throw new Error("dokumen terakhir tidak ditemukan lewat makna");
    await new Promise((r) => setTimeout(r, 2000));
  }

  const queries = corpus.queries.filter((q) => SPLIT === "all" || q.split === SPLIT);
  async function run(mode, min, kw) {
    const rows = [];
    for (const q of queries) {
      const params = new URLSearchParams({ q: q.q, mode });
      if (min !== undefined) params.set("min", String(min));
      if (kw !== undefined) params.set("kw", String(kw));
      const res = await call("GET", `/api/search?${params}`);
      if (res.status !== 200) throw new Error(`kueri ${q.id}: ${res.status}`);
      if (res.body.data.mode !== mode)
        throw new Error(`kueri ${q.id} dijawab dalam mode ${res.body.data.mode}, bukan ${mode}`);
      const ranked = res.body.data.hits.map((h) => keyOf.get(h.id)).filter(Boolean);
      const rank = q.expected ? ranked.indexOf(q.expected) + 1 : 0;
      rows.push({ q, rank, any: ranked.length > 0, top3: ranked.slice(0, 3) });
    }
    return rows;
  }

  function summarize(rows) {
    const out = {};
    for (const cls of ["keyword", "paraphrase", "english", "positive", "none"]) {
      const set = rows.filter((r) => (cls === "positive" ? r.q.class !== "none" : r.q.class === cls));
      if (!set.length) continue;
      if (cls === "none") {
        out.none = { n: set.length, falseHitRate: set.filter((r) => r.any).length / set.length };
      } else {
        out[cls] = {
          n: set.length,
          hit1: set.filter((r) => r.rank === 1).length / set.length,
          hit3: set.filter((r) => r.rank >= 1 && r.rank <= 3).length / set.length,
          mrr: set.reduce((s, r) => s + (r.rank ? 1 / r.rank : 0), 0) / set.length,
        };
      }
    }
    return out;
  }

  const fmt = (x) => x.toFixed(2);
  const result = {
    commit: (() => {
      try {
        return execSync("git rev-parse --short HEAD").toString().trim();
      } catch {
        return null;
      }
    })(),
    model: (() => {
      // Nama model dibaca dari embed/model.mjs (tanpa memuat modulnya, yang butuh dependensi embed).
      const source = readFileSync(new URL("../embed/model.mjs", import.meta.url), "utf8");
      const pick = (name) => source.match(new RegExp(`${name} = process\\.env\\.\\w+ \\?\\? "([^"]+)"`))?.[1];
      return `${pick("MODEL")}@${pick("REVISION")?.slice(0, 12)}:${pick("DTYPE")}`;
    })(),
    split: SPLIT,
    corpus: {
      documents: corpus.documents.length,
      queries: queries.length,
      sha256: createHash("sha256").update(raw).digest("hex"),
    },
    runs: [],
  };
  const floors = MINS.length ? MINS : [undefined];
  if (process.argv.includes("--simulate")) {
    // Penyetelan: ambil daftar peringkat makna dan kata kunci sekali, lalu coba fusi dengan k dan bobot
    // yang berbeda di sini (hanya untuk kueri split yang dipilih, biasanya dev).
    const lists = [];
    for (const q of queries) {
      const get = async (mode) =>
        (
          await call("GET", `/api/search?${new URLSearchParams({ q: q.q, mode, min: String(floors[0] ?? 0) })}`)
        ).body.data.hits.map((h) => keyOf.get(h.id) ?? `x:${h.id}`);
      lists.push({ q, sem: await get("semantic"), kw: await get("keyword") });
    }
    for (const k of [60, 20, 10, 5, 2]) {
      for (const w of [1, 0.5, 0.3, 0.2, 0.1]) {
        const rows = lists.map(({ q, sem, kw }) => {
          const score = new Map();
          sem.forEach((id, i) => score.set(id, (score.get(id) ?? 0) + 1 / (k + i + 1)));
          kw.forEach((id, i) => score.set(id, (score.get(id) ?? 0) + w / (k + i + 1)));
          const ranked = [...score.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([id]) => id)
            .filter((id) => !id.startsWith("x:"));
          return { q, rank: q.expected ? ranked.indexOf(q.expected) + 1 : 0, any: ranked.length > 0 };
        });
        const s = summarize(rows);
        console.log(
          `k=${String(k).padEnd(3)} w=${String(w).padEnd(4)} ` +
            ["keyword", "paraphrase", "english", "positive"]
              .map((c) => `${c.slice(0, 5)} h1 ${fmt(s[c].hit1)} h3 ${fmt(s[c].hit3)}`)
              .join(" | ") +
            ` MRR ${fmt(s.positive.mrr)}`,
        );
      }
    }
    process.exitCode = 0;
  } else {
    const weights = KWS.length ? KWS : [undefined];
    const combos = [{ mode: "keyword" }];
    for (const min of floors) {
      combos.push({ mode: "semantic", min });
      for (const kw of weights) combos.push({ mode: "hybrid", min, kw });
    }
    for (const { mode, min, kw } of combos) {
      const rows = await run(mode, min, kw);
      const s = summarize(rows);
      const label = `${mode.padEnd(8)} min=${String(min ?? "-").padEnd(5)} kw=${String(kw ?? "-").padEnd(4)}`;
      result.runs.push({
        mode,
        min: min ?? null,
        kw: kw ?? null,
        summary: s,
        rows: rows.map((r) => ({ id: r.q.id, rank: r.rank, top3: r.top3 })),
      });
      const p = s.positive;
      console.log(
        `${label} ` +
          ["keyword", "paraphrase", "english"]
            .map((c) => `${c.slice(0, 5)} h1 ${fmt(s[c].hit1)} h3 ${fmt(s[c].hit3)}`)
            .join(" | ") +
          ` | semua h1 ${fmt(p.hit1)} h3 ${fmt(p.hit3)} MRR ${fmt(p.mrr)} | none salah ${fmt(s.none.falseHitRate)}`,
      );
    }
    console.log(JSON.stringify(result));
  }
} finally {
  for (const [key, id] of idOf) {
    await call("DELETE", key.startsWith("n") ? `/api/notes/${id}` : `/api/events/${id}`);
  }
  await call("DELETE", "/api/users/me", { password });
}
