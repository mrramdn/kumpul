// Pemeriksaan dua akun terhadap situs yang berjalan, tanpa dependensi dan tanpa mendaftar akun baru.
//   BASE_URL=https://kumpul.mrramdn.com DEMO_A=email:password DEMO_B=email:password node tests/demo-check.mjs
// A membuat catatan dengan frasa unik, lalu dicek: A bisa membaca dan mengubahnya; B mendapat 404 untuk GET, PUT,
// dan DELETE; daftar catatan B tidak memuatnya; pencarian B tidak menemukannya; tamu mendapat 401. Catatan dihapus
// lagi di akhir. Keluar dengan kode bukan nol bila ada yang tidak sesuai.

const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const account = (name) => {
  const value = process.env[name];
  if (!value || !value.includes(":")) throw new Error(`${name} harus berbentuk email:password`);
  const i = value.indexOf(":");
  return { email: value.slice(0, i), password: value.slice(i + 1) };
};

async function login({ email, password }) {
  const response = await fetch(`${BASE}/api/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (response.status !== 200) throw new Error(`login ${email}: HTTP ${response.status}`);
  const cookie = response.headers.getSetCookie().find((c) => c.startsWith("kumpul_session="));
  return cookie.split(";")[0];
}

async function call(cookie, method, path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: response.status, json };
}

const rows = [];
const check = (scenario, expected, actual, status, ok) => rows.push({ scenario, expected, actual, status, ok });

const a = await login(account("DEMO_A"));
const b = await login(account("DEMO_B"));
const phrase = `kode-${Math.random().toString(36).slice(2, 8)}-lumbung-padi`;
const created = await call(a, "POST", "/api/notes", { title: "Catatan uji dua akun", body: `Frasa unik: ${phrase}` });
const id = created.json?.data?.id;
check("A membuat catatan", "201", created.status === 201 ? "dibuat" : "gagal", created.status, created.status === 201);

try {
  const readA = await call(a, "GET", `/api/notes/${id}`);
  check(
    "A membaca catatannya",
    "200, isi sama",
    readA.json?.data?.body?.includes(phrase) ? "isi sama" : "isi beda",
    readA.status,
    readA.status === 200 && readA.json?.data?.body?.includes(phrase),
  );
  const editA = await call(a, "PUT", `/api/notes/${id}`, {
    title: "Catatan uji dua akun (diubah)",
    body: `Frasa unik: ${phrase}`,
    eventId: null,
  });
  check(
    "A mengubah catatannya",
    "200",
    editA.json?.data?.title?.endsWith("(diubah)") ? "judul berubah" : "tidak berubah",
    editA.status,
    editA.status === 200,
  );

  const getB = await call(b, "GET", `/api/notes/${id}`);
  check("B membaca catatan A", "404", getB.json?.error?.code ?? "-", getB.status, getB.status === 404);
  const putB = await call(b, "PUT", `/api/notes/${id}`, { title: "diambil alih", body: "", eventId: null });
  check("B mengubah catatan A", "404", putB.json?.error?.code ?? "-", putB.status, putB.status === 404);
  const delB = await call(b, "DELETE", `/api/notes/${id}`);
  check("B menghapus catatan A", "404", delB.json?.error?.code ?? "-", delB.status, delB.status === 404);
  const listB = await call(b, "GET", "/api/notes");
  const inList = (listB.json?.data ?? []).some((n) => n.id === id);
  check(
    "Daftar catatan B",
    "tanpa catatan A",
    inList ? "memuat catatan A" : "tanpa catatan A",
    listB.status,
    listB.status === 200 && !inList,
  );
  const searchB = await call(b, "GET", `/api/search?q=${encodeURIComponent(phrase)}`);
  const found =
    JSON.stringify(searchB.json ?? {}).includes(phrase) || (searchB.json?.data?.hits ?? []).some((h) => h.id === id);
  check(
    "Pencarian B atas frasa A",
    "tidak ditemukan",
    found ? "ditemukan" : "tidak ditemukan",
    searchB.status,
    searchB.status === 200 && !found,
  );
  const guest = await call(null, "GET", `/api/notes/${id}`);
  check("Tamu membaca catatan A", "401", guest.json?.error?.code ?? "-", guest.status, guest.status === 401);
  const afterB = await call(a, "GET", `/api/notes/${id}`);
  check(
    "Catatan A setelah percobaan B",
    "200, tidak berubah",
    afterB.json?.data?.title?.endsWith("(diubah)") ? "tidak berubah" : "berubah",
    afterB.status,
    afterB.status === 200 && afterB.json?.data?.title?.endsWith("(diubah)"),
  );
} finally {
  if (id) {
    const del = await call(a, "DELETE", `/api/notes/${id}`);
    check("A menghapus catatannya", "204", del.status === 204 ? "dihapus" : "gagal", del.status, del.status === 204);
  }
}

console.log(`# ${BASE}, ${new Date().toISOString()}`);
const width = (k) => Math.max(k.length, ...rows.map((r) => String(r[k]).length));
const cols = ["scenario", "expected", "actual", "status"];
const head = ["Skenario", "Diharapkan", "Aktual", "HTTP"];
const w = cols.map((c, i) => Math.max(width(c), head[i].length));
const line = (vals) => "| " + vals.map((v, i) => String(v).padEnd(w[i])).join(" | ") + " |";
console.log(line(head));
console.log("|" + w.map((n) => "-".repeat(n + 2)).join("|") + "|");
for (const r of rows)
  console.log(line([r.scenario, r.expected, r.actual, r.status]) + (r.ok ? "" : "  <- TIDAK SESUAI"));
const failed = rows.filter((r) => !r.ok).length;
console.log(failed ? `${failed} skenario tidak sesuai.` : "Semua skenario sesuai.");
process.exit(failed ? 1 : 0);
