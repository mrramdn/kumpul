// Uji REST API Kumpul dari luar, seperti klien sungguhan.
// Jalankan saat stack hidup: docker compose --profile test run --rm uji
// Atau dari laptop (Node 22+): BASE_URL=http://localhost:3000 node --test tests/
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const RUN = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** Satu klien = satu browser: menyimpan cookie sesi dari respons dan mengirimnya lagi. */
function client() {
  let cookie = "";
  return async function call(method, path, { body, lang = "id" } = {}) {
    const headers = { "Accept-Language": lang };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (cookie) headers.Cookie = cookie;
    const response = await fetch(BASE_URL + path, {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    for (const line of response.headers.getSetCookie()) {
      const [name, value] = line.split(";")[0].split("=");
      if (name === "kumpul_session") cookie = value ? `${name}=${value}` : "";
    }
    const text = await response.text();
    const json = response.headers.get("content-type")?.includes("application/json") && text ? JSON.parse(text) : text;
    return { status: response.status, headers: response.headers, body: json };
  };
}

/** Tanggal dan jam WIB dalam format input form, misalnya wib(3, 13) = tiga hari lagi jam 13.00. */
function wib(daysFromNow, hour) {
  const date = new Date(Date.now() + daysFromNow * 86_400_000 + 7 * 3_600_000).toISOString().slice(0, 10);
  return `${date}T${String(hour).padStart(2, "0")}:00`;
}

const guest = client();
const owner = client();
const attendee = client();
const other = client();
const accounts = [
  [owner, "Penyelenggara Uji"],
  [attendee, "Peserta Uji"],
  [other, "Akun Lain Uji"],
];
const emailOf = (index) => `uji-${RUN}-${index}@example.test`;

function eventBody(overrides = {}) {
  return {
    title: "Acara uji otomatis",
    host: "Tim penguji",
    location: "Lab Komputer 3",
    startsAt: wib(10, 13),
    endsAt: wib(10, 15),
    capacity: 2,
    ...overrides,
  };
}

async function createEvent(overrides = {}) {
  const response = await owner("POST", "/api/events", { body: eventBody(overrides) });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body.data;
}

before(async () => {
  for (const [index, [call, name]] of accounts.entries()) {
    const response = await call("POST", "/api/users", {
      body: { name, email: emailOf(index), password: "rahasia-uji-123" },
    });
    assert.equal(response.status, 201, JSON.stringify(response.body));
  }
});

// Akun uji dihapus lagi; acara dan pendaftarannya ikut terhapus (ON DELETE CASCADE).
after(async () => {
  for (const [call] of accounts) await call("DELETE", "/api/users/me");
});

describe("layanan", () => {
  test("health: web dan database sehat", async () => {
    const response = await guest("GET", "/api/health");
    assert.equal(response.status, 200);
    assert.equal(response.body.status, "ok");
    assert.equal(response.body.database, "up");
    assert.equal(response.body.databaseRole, "kumpul_app");
  });

  test("dokumentasi API tersedia dalam dua bahasa", async () => {
    const english = await guest("GET", "/api/openapi.json?lang=en");
    assert.equal(english.status, 200);
    assert.equal(english.body.openapi, "3.1.0");
    assert.equal(english.body.paths["/api/events"].get.summary, "List events");
    const indonesian = await guest("GET", "/api/openapi.json?lang=id");
    assert.equal(indonesian.body.paths["/api/events"].get.summary, "Daftar acara");
    const page = await guest("GET", "/api/docs");
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type"), /text\/html/);
  });
});

describe("akun", () => {
  test("email disimpan huruf kecil dan tidak bisa dipakai dua kali", async () => {
    const response = await guest("POST", "/api/users", {
      body: { name: "Ganda", email: emailOf(0).toUpperCase(), password: "rahasia-uji-123" },
    });
    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "EMAIL_TAKEN");
  });

  test("isian akun divalidasi, pesannya ikut bahasa", async () => {
    const response = await guest("POST", "/api/users", {
      lang: "en",
      body: { name: "A", email: "x", password: "123" },
    });
    assert.equal(response.status, 400);
    assert.equal(response.body.error.message, "Some fields are invalid.");
    assert.equal(response.body.error.fields.password, "Password must be at least 8 characters.");
  });

  test("masuk, cek sesi, lalu keluar", async () => {
    const login = client();
    const wrong = await login("POST", "/api/session", { body: { email: emailOf(1), password: "password-salah" } });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.error.code, "INVALID_CREDENTIALS");

    const ok = await login("POST", "/api/session", { body: { email: emailOf(1), password: "rahasia-uji-123" } });
    assert.equal(ok.status, 200);
    assert.equal((await login("GET", "/api/session")).body.data.user.email, emailOf(1));

    assert.equal((await login("DELETE", "/api/session")).status, 204);
    assert.equal((await login("GET", "/api/session")).body.data.user, null);
  });
});

describe("acara", () => {
  test("daftar acara bisa dibaca tanpa login; filter yang tidak dikenal ditolak", async () => {
    const list = await guest("GET", "/api/events?when=upcoming");
    assert.equal(list.status, 200);
    assert.ok(Array.isArray(list.body.data));
    const invalid = await guest("GET", "/api/events?when=besok");
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error.code, "INVALID_FILTER");
  });

  test("membuat acara butuh login", async () => {
    const response = await guest("POST", "/api/events", { body: eventBody() });
    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, "UNAUTHORIZED");
  });

  test("input tidak valid ditolak dengan pesan per isian", async () => {
    const response = await owner("POST", "/api/events", { body: eventBody({ title: "ab", host: "", capacity: 0 }) });
    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, "VALIDATION_ERROR");
    assert.equal(response.body.error.fields.title, "Judul minimal 3 karakter.");
    assert.equal(response.body.error.fields.host, "Penyelenggara wajib diisi.");
    assert.ok(response.body.error.fields.capacity);
  });

  test("waktu selesai harus setelah waktu mulai", async () => {
    const response = await owner("POST", "/api/events", {
      body: eventBody({ startsAt: wib(5, 12), endsAt: wib(5, 10) }),
    });
    assert.equal(response.status, 400);
    assert.equal(response.body.error.fields.endsAt, "Waktu selesai harus setelah waktu mulai.");
  });

  test("body yang bukan JSON ditolak", async () => {
    const response = await owner("POST", "/api/events", { body: "{bukan json" });
    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, "INVALID_JSON");
  });

  test("ID yang bukan UUID ditolak, ID yang tidak ada 404", async () => {
    const invalid = await guest("GET", "/api/events/123");
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error.code, "INVALID_ID");
    const missing = await guest("GET", `/api/events/${UNKNOWN_ID}`);
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, "EVENT_NOT_FOUND");
  });

  test("CRUD oleh pemilik: buat, baca, ubah, hapus", async () => {
    const event = await createEvent({ title: "Acara CRUD", startsAt: wib(7, 9), endsAt: wib(7, 11) });
    assert.match(event.id, /^[0-9a-f-]{36}$/);
    // 09.00 WIB = 02.00 UTC
    assert.equal(event.startsAt.slice(11, 16), "02:00");

    const read = await guest("GET", `/api/events/${event.id}`);
    assert.equal(read.status, 200);
    assert.equal(read.body.data.title, "Acara CRUD");

    const updated = await owner("PUT", `/api/events/${event.id}`, {
      body: eventBody({ title: "Acara CRUD (diubah)", startsAt: wib(7, 9), endsAt: wib(7, 12), capacity: null }),
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data.title, "Acara CRUD (diubah)");
    assert.equal(updated.body.data.capacity, null);

    assert.equal((await owner("DELETE", `/api/events/${event.id}`)).status, 204);
    assert.equal((await guest("GET", `/api/events/${event.id}`)).status, 404);
  });

  test("akun lain tidak bisa mengubah atau menghapus acara", async () => {
    const event = await createEvent({ title: "Acara milik orang lain" });
    const edit = await other("PUT", `/api/events/${event.id}`, { body: eventBody({ title: "Diambil alih" }) });
    assert.equal(edit.status, 403);
    assert.equal(edit.body.error.code, "NOT_EVENT_OWNER");
    // Isian yang tidak valid pun tetap 403: hak akses dicek sebelum validasi.
    const invalid = await other("PUT", `/api/events/${event.id}`, { body: { title: "x" } });
    assert.equal(invalid.status, 403);
    assert.equal((await other("DELETE", `/api/events/${event.id}`)).status, 403);
    assert.equal((await guest("GET", `/api/events/${event.id}`)).body.data.title, "Acara milik orang lain");
  });
});

describe("pendaftaran", () => {
  test("mendaftar butuh login, dan hanya sekali per akun", async () => {
    const event = await createEvent({ title: "Acara daftar sekali" });
    assert.equal((await guest("POST", `/api/events/${event.id}/registrations`)).status, 401);

    const first = await attendee("POST", `/api/events/${event.id}/registrations`);
    assert.equal(first.status, 201);
    assert.equal(first.body.data.email, emailOf(1));

    const again = await attendee("POST", `/api/events/${event.id}/registrations`);
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, "ALREADY_REGISTERED");

    const mine = await attendee("GET", "/api/me/events");
    assert.ok(mine.body.data.attending.some((item) => item.id === event.id));
  });

  test("kuota, email peserta, dan kapasitas", async () => {
    const event = await createEvent({ title: "Acara kuota satu", capacity: 1 });
    const registered = await attendee("POST", `/api/events/${event.id}/registrations`);
    assert.equal(registered.status, 201);

    // Acara penuh: pendaftar berikutnya masuk daftar tunggu, bukan ditolak.
    const full = await other("POST", `/api/events/${event.id}/registrations`);
    assert.equal(full.status, 201);
    assert.equal(full.body.data.status, "waitlisted");
    assert.equal(full.body.data.position, 1);

    // Pemilik melihat email lengkap; akun lain melihat versi disamarkan.
    const forOwner = await owner("GET", `/api/events/${event.id}/registrations`);
    assert.equal(forOwner.body.data[0].email, emailOf(1));
    const forOther = await other("GET", `/api/events/${event.id}/registrations`);
    assert.match(forOther.body.data[0].email, /^uj\*\*\*@example\.test$/);
    assert.equal(forOther.body.data.length, 1, "yang menunggu belum menjadi peserta");

    const shrink = await owner("PUT", `/api/events/${event.id}`, {
      body: eventBody({ title: "Acara kuota satu", capacity: 0 }),
    });
    assert.equal(shrink.status, 400);
  });

  test("peserta membatalkan sendiri; akun lain tidak bisa; pemilik bisa menghapus peserta", async () => {
    const event = await createEvent({ title: "Acara pembatalan", capacity: 5 });
    const a = await attendee("POST", `/api/events/${event.id}/registrations`);
    const b = await other("POST", `/api/events/${event.id}/registrations`);

    const shrink = await owner("PUT", `/api/events/${event.id}`, {
      body: eventBody({ title: "Acara pembatalan", capacity: 1 }),
    });
    assert.equal(shrink.status, 409);
    assert.equal(shrink.body.error.code, "CAPACITY_BELOW_REGISTERED");

    const notMine = await other("DELETE", `/api/events/${event.id}/registrations/${a.body.data.id}`);
    assert.equal(notMine.status, 403);
    assert.equal((await attendee("DELETE", `/api/events/${event.id}/registrations/${a.body.data.id}`)).status, 204);
    assert.equal((await owner("DELETE", `/api/events/${event.id}/registrations/${b.body.data.id}`)).status, 204);
    assert.equal((await owner("GET", `/api/events/${event.id}/registrations`)).body.data.length, 0);
  });

  test("pendaftaran ditutup untuk acara yang sudah selesai", async () => {
    const event = await createEvent({ title: "Acara kemarin", startsAt: wib(-2, 8), endsAt: wib(-2, 10) });
    const response = await attendee("POST", `/api/events/${event.id}/registrations`);
    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "EVENT_ENDED");
  });
});

describe("catatan pribadi", () => {
  // owner = akun A, other = akun B.
  test("A membuat, membaca, dan mengubah catatannya sendiri", async () => {
    const created = await owner("POST", "/api/notes", { body: { title: "Catatan A", body: "Isi rahasia A" } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id = created.body.data.id;
    const read = await owner("GET", `/api/notes/${id}`);
    assert.equal(read.status, 200);
    assert.equal(read.body.data.body, "Isi rahasia A");
    const updated = await owner("PUT", `/api/notes/${id}`, { body: { title: "Catatan A", body: "Isi baru A" } });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data.body, "Isi baru A");
    const list = await owner("GET", "/api/notes");
    assert.ok(list.body.data.some((note) => note.id === id));
  });

  test("B tidak bisa membaca, mengubah, atau menghapus catatan A", async () => {
    const created = await owner("POST", "/api/notes", { body: { title: "Milik A", body: "Hanya untuk A" } });
    const id = created.body.data.id;

    const read = await other("GET", `/api/notes/${id}`);
    assert.equal(read.status, 404);
    assert.equal(read.body.error.code, "NOTE_NOT_FOUND");
    const update = await other("PUT", `/api/notes/${id}`, { body: { title: "Diubah B", body: "x" } });
    assert.equal(update.status, 404);
    const remove = await other("DELETE", `/api/notes/${id}`);
    assert.equal(remove.status, 404);
    const list = await other("GET", "/api/notes");
    assert.equal(list.status, 200);
    assert.ok(!list.body.data.some((note) => note.id === id));

    // Catatan A tidak berubah.
    const still = await owner("GET", `/api/notes/${id}`);
    assert.equal(still.body.data.title, "Milik A");
    assert.equal(still.body.data.body, "Hanya untuk A");
  });

  test("tamu ditolak; isian divalidasi", async () => {
    assert.equal((await guest("GET", "/api/notes")).status, 401);
    assert.equal((await guest("POST", "/api/notes", { body: { title: "x" } })).status, 401);
    const empty = await owner("POST", "/api/notes", { body: { title: "  ", body: "" } });
    assert.equal(empty.status, 400);
    assert.ok(empty.body.error.fields.title);
    const long = await owner("POST", "/api/notes", { body: { title: "Panjang", body: "a".repeat(4001) } });
    assert.equal(long.status, 400);
    assert.ok(long.body.error.fields.body);
    const badEvent = await owner("POST", "/api/notes", { body: { title: "Acara hilang", eventId: UNKNOWN_ID } });
    assert.equal(badEvent.status, 404);
  });

  test("catatan bisa dikaitkan dengan acara dan disaring per acara", async () => {
    const event = await createEvent({ title: "Acara bercatatan" });
    const note = await owner("POST", "/api/notes", { body: { title: "Persiapan", eventId: event.id } });
    assert.equal(note.status, 201);
    assert.equal(note.body.data.eventTitle, "Acara bercatatan");
    const list = await owner("GET", `/api/notes?eventId=${event.id}`);
    assert.deepEqual(
      list.body.data.map((n) => n.id),
      [note.body.data.id],
    );
    assert.equal((await other("GET", `/api/notes?eventId=${event.id}`)).body.data.length, 0);
  });
});

describe("pencarian", () => {
  const MODES = ["keyword", "semantic", "hybrid"];

  async function waitIndexed(call, q, predicate, mode = "hybrid") {
    for (let attempt = 0; attempt < 60; attempt++) {
      const response = await call("GET", `/api/search?mode=${mode}&q=${encodeURIComponent(q)}`);
      if (response.status === 200 && predicate(response.body.data)) return response.body.data;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    assert.fail(`tidak ditemukan dalam 60 detik: ${q}`);
  }

  test("acara baru ditemukan lewat kata kunci dan lewat makna", async () => {
    const event = await createEvent({
      title: `Turnamen Catur Cepat ${RUN}`,
      description: "Pertandingan catur kilat sistem Swiss untuk semua tingkat, papan dan jam disediakan panitia.",
    });
    const byKeyword = await waitIndexed(
      guest,
      "catur",
      (data) => data.hits.some((hit) => hit.id === event.id),
      "keyword",
    );
    assert.equal(byKeyword.mode, "keyword");
    const health = await guest("GET", "/api/health");
    if (health.body.embedding !== "up") return;
    const byMeaning = await waitIndexed(guest, "kompetisi catur cepat", (data) =>
      data.hits.some((hit) => hit.id === event.id && hit.matchedBy.includes("semantic")),
    );
    assert.equal(byMeaning.mode, "hybrid");
  });

  test("catatan A hanya ditemukan oleh A, tidak oleh B atau tamu, di semua mode", async () => {
    const phrase = `sandi-${RUN}`;
    const note = await owner("POST", "/api/notes", {
      body: { title: "Rahasia pencarian", body: `Kode lemari ${phrase}` },
    });
    assert.equal(note.status, 201);
    await waitIndexed(owner, phrase, (data) => data.hits.some((hit) => hit.id === note.body.data.id), "keyword");
    for (const mode of MODES) {
      for (const [who, call] of [
        ["B", other],
        ["tamu", guest],
      ]) {
        const response = await call("GET", `/api/search?mode=${mode}&q=${encodeURIComponent(`kode lemari ${phrase}`)}`);
        assert.equal(response.status, 200);
        const leaked = response.body.data.hits.filter(
          (hit) => hit.kind === "note" || JSON.stringify(hit).includes(phrase),
        );
        assert.deepEqual(leaked, [], `${who} melihat catatan A dalam mode ${mode}`);
      }
    }
  });

  test("teks pengguna dikembalikan apa adanya, bukan HTML", async () => {
    const title = `<img src=x onerror=alert(1)> markup ${RUN}`;
    const event = await createEvent({ title, description: "Uji markup di judul." });
    const data = await waitIndexed(guest, `markup ${RUN}`, (d) => d.hits.some((hit) => hit.id === event.id), "keyword");
    assert.equal(data.hits.find((h) => h.id === event.id).title, title);
  });

  test("kueri divalidasi", async () => {
    assert.equal((await guest("GET", "/api/search?q=")).status, 400);
    assert.equal((await guest("GET", `/api/search?q=${"a".repeat(201)}`)).status, 400);
    assert.equal((await guest("GET", "/api/search?q=futsal&mode=semua")).status, 400);
    assert.equal((await guest("GET", "/api/search?q=futsal&kind=user")).status, 400);
  });

  test("acara serupa menjawab daftar", async () => {
    const event = await createEvent({ title: `Acara serupa ${RUN}` });
    const response = await guest("GET", `/api/events/${event.id}/similar`);
    assert.equal(response.status, 200);
    assert.ok(Array.isArray(response.body.data));
  });
});

describe("tanya dan kuota AI", () => {
  test("permintaan dari situs lain ditolak", async () => {
    const response = await fetch(`${BASE_URL}/api/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://situs-lain.example" },
      body: JSON.stringify({ title: "x" }),
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, "FORBIDDEN_ORIGIN");
  });

  test("tamu ditolak; tanpa kunci API fitur AI mati dengan jelas", async () => {
    assert.equal((await guest("POST", "/api/ask", { body: { question: "halo" } })).status, 401);
    assert.equal((await guest("GET", "/api/ai/quota")).status, 401);
    const quota = await owner("GET", "/api/ai/quota");
    assert.equal(quota.status, 200);
    assert.equal(typeof quota.body.data.remaining, "number");
    // Uji ini juga dijalankan ke produksi: jangan pernah memanggil model sungguhan dari sini.
    const health = await guest("GET", "/api/health");
    if (health.body.ai === "on") return;
    assert.equal(quota.body.data.enabled, false);
    const ask = await owner("POST", "/api/ask", { body: { question: "Acara apa minggu ini?" } });
    assert.equal(ask.status, 503);
    assert.equal(ask.body.error.code, "AI_UNAVAILABLE");
  });
});

describe("rencana", () => {
  // owner = A (pembuat), attendee = B (bergabung lewat tautan), other = C (memegang tautan, tidak bergabung).
  const ids = {};
  let plan;
  let otherPlan;

  async function userId(call) {
    return (await call("GET", "/api/session")).body.data.user.id;
  }

  function planBody(overrides = {}) {
    return {
      title: "Rencana uji otomatis",
      description: "Mencari waktu latihan bersama.",
      slots: [
        { startsAt: wib(20, 19), endsAt: wib(20, 21) },
        { startsAt: wib(21, 19), endsAt: wib(21, 21) },
      ],
      places: [{ name: "Lapangan Uji", detail: "Pintu timur" }],
      ...overrides,
    };
  }

  async function createPlan(call = owner, overrides = {}) {
    const response = await call("POST", "/api/plans", { body: planBody(overrides) });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    return response.body.data;
  }

  /** Membuat akun uji sementara; dihapus oleh pemanggil. */
  async function tempAccounts(count, label) {
    const calls = Array.from({ length: count }, () => client());
    for (let start = 0; start < count; start += 10) {
      await Promise.all(
        calls.slice(start, start + 10).map(async (call, offset) => {
          const response = await call("POST", "/api/users", {
            body: {
              name: `${label} ${start + offset}`,
              email: `uji-${RUN}-${label}-${start + offset}@example.test`,
              password: "rahasia-uji-123",
            },
          });
          assert.equal(response.status, 201, JSON.stringify(response.body));
        }),
      );
    }
    return calls;
  }

  async function removeAccounts(calls) {
    for (let start = 0; start < calls.length; start += 10) {
      await Promise.all(calls.slice(start, start + 10).map((call) => call("DELETE", "/api/users/me")));
    }
  }

  before(async () => {
    ids.owner = await userId(owner);
    ids.attendee = await userId(attendee);
    ids.other = await userId(other);
  });

  test("pembuat membuat rencana; tamu dan orang luar hanya melihat pratinjau", async () => {
    assert.equal((await guest("POST", "/api/plans", { body: planBody() })).status, 401);
    assert.equal((await guest("GET", "/api/plans")).status, 401);
    plan = await createPlan();
    assert.equal(plan.status, "open");
    assert.equal(plan.isOwner, true);
    assert.equal(plan.slots.length, 2);
    assert.equal(plan.places.length, 1);
    assert.deepEqual(
      plan.participants.map((p) => p.userId),
      [ids.owner],
    );

    const mine = await owner("GET", `/api/plans/${plan.id}`);
    assert.equal(mine.body.data.access, "member");
    assert.ok((await owner("GET", "/api/plans")).body.data.some((item) => item.id === plan.id));

    for (const [who, call] of [
      ["tamu", guest],
      ["C", other],
    ]) {
      const response = await call("GET", `/api/plans/${plan.id}`);
      assert.equal(response.status, 200, who);
      assert.equal(response.body.data.access, "preview", who);
      assert.equal(response.body.data.plan.title, "Rencana uji otomatis");
      assert.equal(response.body.data.plan.slotCount, 2);
      assert.equal(response.body.data.plan.slots, undefined, `${who} melihat waktu`);
      assert.equal(response.body.data.plan.description, undefined, `${who} melihat deskripsi`);
      assert.equal(JSON.stringify(response.body).includes("Lapangan Uji"), false, `${who} melihat tempat`);
    }
    assert.equal((await guest("GET", `/api/plans/${plan.id}`)).body.data.plan.canJoin, false);
    assert.equal((await other("GET", `/api/plans/${plan.id}`)).body.data.plan.canJoin, true);
    assert.ok(!(await other("GET", "/api/plans")).body.data.some((item) => item.id === plan.id));

    const missing = await guest("GET", `/api/plans/${UNKNOWN_ID}`);
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, "PLAN_NOT_FOUND");
    assert.equal((await guest("GET", "/api/plans/123")).status, 400);
  });

  test("orang luar tidak bisa melakukan aksi peserta atau pembuat", async () => {
    const slotId = plan.slots[0].id;
    const placeId = plan.places[0].id;
    const attempts = [
      ["PUT", `/api/plans/${plan.id}/availability`, { answers: [{ slotId, answer: "yes" }] }],
      ["PUT", `/api/plans/${plan.id}/votes`, { placeIds: [placeId] }],
      ["POST", `/api/plans/${plan.id}/places`, { name: "Usulan C" }],
      ["POST", `/api/plans/${plan.id}/slots`, { startsAt: wib(22, 19), endsAt: wib(22, 21) }],
      ["POST", `/api/plans/${plan.id}/finalize`, { slotId }],
      ["DELETE", `/api/plans/${plan.id}/finalize`, undefined],
      ["PUT", `/api/plans/${plan.id}`, { title: "Diambil alih C" }],
      ["DELETE", `/api/plans/${plan.id}/slots/${slotId}`, undefined],
      ["DELETE", `/api/plans/${plan.id}/places/${placeId}`, undefined],
      ["DELETE", `/api/plans/${plan.id}/participants/${ids.owner}`, undefined],
      ["DELETE", `/api/plans/${plan.id}`, undefined],
    ];
    for (const [method, path, body] of attempts) {
      const response = await other(method, path, { body });
      assert.equal(response.status, 403, `${method} ${path}: ${JSON.stringify(response.body)}`);
      assert.equal(response.body.error.code, "NOT_PLAN_MEMBER", `${method} ${path}`);
      const anonymous = await guest(method, path, { body });
      assert.equal(anonymous.status, 401, `tamu ${method} ${path}`);
    }
    const still = await owner("GET", `/api/plans/${plan.id}`);
    assert.equal(still.body.data.plan.title, "Rencana uji otomatis");
    assert.equal(still.body.data.plan.status, "open");
    assert.equal(still.body.data.plan.places.length, 1);
  });

  test("setelah bergabung, peserta menjawab dan memilih, tetapi tidak menambah waktu atau menetapkan", async () => {
    const joined = await attendee("POST", `/api/plans/${plan.id}/participants`);
    assert.equal(joined.status, 200, JSON.stringify(joined.body));
    assert.equal(joined.body.data.participants.length, 2);
    assert.equal((await attendee("POST", `/api/plans/${plan.id}/participants`)).status, 200);

    const [slot1, slot2] = plan.slots;
    const ownerAnswer = await owner("PUT", `/api/plans/${plan.id}/availability`, {
      body: { answers: [{ slotId: slot1.id, answer: "no" }] },
    });
    assert.equal(ownerAnswer.status, 200);

    const answered = await attendee("PUT", `/api/plans/${plan.id}/availability`, {
      body: {
        answers: [
          { slotId: slot1.id, answer: "maybe" },
          { slotId: slot2.id, answer: "yes" },
        ],
      },
    });
    assert.equal(answered.status, 200, JSON.stringify(answered.body));
    const bySlot = new Map(answered.body.data.slots.map((slot) => [slot.id, slot]));
    assert.equal(bySlot.get(slot1.id).myAnswer, "maybe");
    assert.equal(bySlot.get(slot2.id).yes, 1);
    assert.equal(answered.body.data.bestSlotId, slot2.id);
    // Jawaban A tidak tersentuh oleh jawaban B.
    assert.deepEqual(
      bySlot.get(slot1.id).answers.find((answer) => answer.userId === ids.owner),
      { userId: ids.owner, answer: "no" },
    );

    const voted = await attendee("PUT", `/api/plans/${plan.id}/votes`, { body: { placeIds: [plan.places[0].id] } });
    assert.equal(voted.status, 200);
    assert.equal(voted.body.data.places[0].votes, 1);
    assert.equal(voted.body.data.places[0].myVote, true);

    const suggested = await attendee("POST", `/api/plans/${plan.id}/places`, { body: { name: "Usulan B" } });
    assert.equal(suggested.status, 201);
    const placeB = suggested.body.data.places.find((place) => place.name === "Usulan B");
    assert.equal(placeB.createdBy, ids.attendee);
    assert.equal(placeB.canRemove, true);
    assert.equal(suggested.body.data.places.find((place) => place.name === "Lapangan Uji").canRemove, false);

    const removeOwners = await attendee("DELETE", `/api/plans/${plan.id}/places/${plan.places[0].id}`);
    assert.equal(removeOwners.status, 403);
    assert.equal(removeOwners.body.error.code, "NOT_PLAN_OWNER");
    for (const [method, path, body] of [
      ["POST", `/api/plans/${plan.id}/slots`, { startsAt: wib(22, 19), endsAt: wib(22, 21) }],
      ["DELETE", `/api/plans/${plan.id}/slots/${slot1.id}`, undefined],
      ["POST", `/api/plans/${plan.id}/finalize`, { slotId: slot2.id }],
      ["PUT", `/api/plans/${plan.id}`, { title: "Diubah B" }],
      ["DELETE", `/api/plans/${plan.id}/participants/${ids.owner}`, undefined],
      ["DELETE", `/api/plans/${plan.id}`, undefined],
    ]) {
      const response = await attendee(method, path, { body });
      assert.equal(response.status, 403, `${method} ${path}: ${JSON.stringify(response.body)}`);
      assert.equal(response.body.error.code, "NOT_PLAN_OWNER", `${method} ${path}`);
    }
    const mine = await attendee("GET", "/api/plans");
    const summary = mine.body.data.find((item) => item.id === plan.id);
    assert.equal(summary.unansweredCount, 0);
    assert.equal(summary.isOwner, false);
  });

  test("waktu atau tempat dari rencana lain ditolak", async () => {
    otherPlan = await createPlan(owner, { title: "Rencana kedua A" });
    const foreignSlot = otherPlan.slots[0].id;
    const foreignPlace = otherPlan.places[0].id;
    const answer = await attendee("PUT", `/api/plans/${plan.id}/availability`, {
      body: { answers: [{ slotId: foreignSlot, answer: "yes" }] },
    });
    assert.equal(answer.status, 404);
    assert.equal(answer.body.error.code, "SLOT_NOT_FOUND");
    const vote = await attendee("PUT", `/api/plans/${plan.id}/votes`, { body: { placeIds: [foreignPlace] } });
    assert.equal(vote.status, 404);
    assert.equal(vote.body.error.code, "PLACE_NOT_FOUND");
    const bySlot = await owner("POST", `/api/plans/${plan.id}/finalize`, { body: { slotId: foreignSlot } });
    assert.equal(bySlot.status, 404);
    assert.equal(bySlot.body.error.code, "SLOT_NOT_FOUND");
    const byPlace = await owner("POST", `/api/plans/${plan.id}/finalize`, {
      body: { slotId: plan.slots[0].id, placeId: foreignPlace },
    });
    assert.equal(byPlace.status, 404);
    assert.equal(byPlace.body.error.code, "PLACE_NOT_FOUND");
    assert.equal((await owner("GET", `/api/plans/${plan.id}`)).body.data.plan.status, "open");
  });

  test("pembuat menetapkan; jawaban lalu ditolak; membuka kembali berhasil", async () => {
    const current = (await owner("GET", `/api/plans/${plan.id}`)).body.data.plan;
    const fixed = await owner("POST", `/api/plans/${plan.id}/finalize`, {
      body: { slotId: current.bestSlotId, placeId: current.places[0].id },
    });
    assert.equal(fixed.status, 200, JSON.stringify(fixed.body));
    assert.equal(fixed.body.data.status, "final");
    assert.equal(fixed.body.data.finalSlotId, current.bestSlotId);

    for (const [call, method, path, body] of [
      [
        attendee,
        "PUT",
        `/api/plans/${plan.id}/availability`,
        { answers: [{ slotId: current.slots[0].id, answer: "yes" }] },
      ],
      [attendee, "PUT", `/api/plans/${plan.id}/votes`, { placeIds: [] }],
      [attendee, "POST", `/api/plans/${plan.id}/places`, { name: "Usulan terlambat" }],
      [owner, "POST", `/api/plans/${plan.id}/slots`, { startsAt: wib(23, 19), endsAt: wib(23, 21) }],
      [owner, "DELETE", `/api/plans/${plan.id}/slots/${current.slots[0].id}`, undefined],
    ]) {
      const response = await call(method, path, { body });
      assert.equal(response.status, 409, `${method} ${path}: ${JSON.stringify(response.body)}`);
      assert.equal(response.body.error.code, "PLAN_CLOSED");
    }

    const listed = (await attendee("GET", "/api/plans")).body.data.find((item) => item.id === plan.id);
    assert.equal(listed.status, "final");
    assert.ok(listed.finalStartsAt);

    const reopened = await owner("DELETE", `/api/plans/${plan.id}/finalize`);
    assert.equal(reopened.status, 200);
    assert.equal(reopened.body.data.status, "open");
    assert.equal(reopened.body.data.finalSlotId, null);
    const again = await attendee("PUT", `/api/plans/${plan.id}/availability`, {
      body: { answers: [{ slotId: current.slots[0].id, answer: "yes" }] },
    });
    assert.equal(again.status, 200);
  });

  test("keluar menghapus jawaban; pembuat tidak bisa keluar; yang dikeluarkan tidak bisa bergabung lagi", async () => {
    const left = await attendee("DELETE", `/api/plans/${plan.id}/participants/${ids.attendee}`);
    assert.equal(left.status, 204);
    assert.equal((await attendee("GET", `/api/plans/${plan.id}`)).body.data.access, "preview");
    const afterLeave = (await owner("GET", `/api/plans/${plan.id}`)).body.data.plan;
    assert.ok(afterLeave.slots.every((slot) => slot.answers.every((answer) => answer.userId !== ids.attendee)));
    assert.ok(afterLeave.places.every((place) => !place.voters.includes(ids.attendee)));

    const ownerLeaves = await owner("DELETE", `/api/plans/${plan.id}/participants/${ids.owner}`);
    assert.equal(ownerLeaves.status, 409);
    assert.equal(ownerLeaves.body.error.code, "OWNER_STAYS");
    const notMember = await owner("DELETE", `/api/plans/${plan.id}/participants/${ids.other}`);
    assert.equal(notMember.status, 404);
    assert.equal(notMember.body.error.code, "PARTICIPANT_NOT_FOUND");

    assert.equal((await attendee("POST", `/api/plans/${plan.id}/participants`)).status, 200);
    assert.equal((await owner("DELETE", `/api/plans/${plan.id}/participants/${ids.attendee}`)).status, 204);
    const rejoin = await attendee("POST", `/api/plans/${plan.id}/participants`);
    assert.equal(rejoin.status, 404);
    assert.equal(rejoin.body.error.code, "PLAN_NOT_FOUND");
    const preview = await attendee("GET", `/api/plans/${plan.id}`);
    assert.equal(preview.body.data.access, "preview");
    assert.equal(preview.body.data.plan.canJoin, false);
  });

  test("isian divalidasi; waktu ke-13 dan tempat ke-13 ditolak", async () => {
    const thirteen = Array.from({ length: 13 }, (_, index) => ({
      startsAt: wib(30 + index, 9),
      endsAt: wib(30 + index, 10),
    }));
    const tooMany = await owner("POST", "/api/plans", { body: planBody({ slots: thirteen }) });
    assert.equal(tooMany.status, 400);
    assert.ok(tooMany.body.error.fields.slots);
    const backwards = await owner("POST", "/api/plans", {
      body: planBody({ slots: [{ startsAt: wib(20, 12), endsAt: wib(20, 10) }] }),
    });
    assert.equal(backwards.status, 400);
    assert.equal(backwards.body.error.fields["slots.0.endsAt"], "Waktu selesai harus setelah waktu mulai.");
    const noSlots = await owner("POST", "/api/plans", { body: planBody({ slots: [], title: "ab" }) });
    assert.equal(noSlots.status, 400);
    assert.ok(noSlots.body.error.fields.slots);
    assert.ok(noSlots.body.error.fields.title);
    const duplicate = await owner("POST", "/api/plans", {
      body: planBody({ slots: [plan.slots[0], plan.slots[0]].map(({ startsAt, endsAt }) => ({ startsAt, endsAt })) }),
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.code, "SLOT_EXISTS");
    const badAnswer = await owner("PUT", `/api/plans/${plan.id}/availability`, {
      body: { answers: [{ slotId: plan.slots[0].id, answer: "ya" }] },
    });
    assert.equal(badAnswer.status, 400);

    const full = await createPlan(owner, { title: "Rencana batas", slots: thirteen.slice(0, 12) });
    const slot13 = await owner("POST", `/api/plans/${full.id}/slots`, { body: thirteen[12] });
    assert.equal(slot13.status, 409);
    assert.equal(slot13.body.error.code, "PLAN_LIMIT_REACHED");
    for (let index = 2; index <= 12; index++) {
      const response = await owner("POST", `/api/plans/${full.id}/places`, { body: { name: `Tempat ${index}` } });
      assert.equal(response.status, 201, JSON.stringify(response.body));
    }
    const place13 = await owner("POST", `/api/plans/${full.id}/places`, { body: { name: "Tempat 13" } });
    assert.equal(place13.status, 409);
    assert.equal(place13.body.error.code, "PLAN_LIMIT_REACHED");
    assert.equal((await owner("DELETE", `/api/plans/${full.id}`)).status, 204);
  });

  test("peserta ke-51 ditolak", async () => {
    const crowded = await createPlan(owner, { title: "Rencana ramai" });
    const extra = await tempAccounts(49, "ramai");
    try {
      for (let start = 0; start < extra.length; start += 10) {
        const results = await Promise.all(
          extra.slice(start, start + 10).map((call) => call("POST", `/api/plans/${crowded.id}/participants`)),
        );
        for (const result of results) assert.equal(result.status, 200, JSON.stringify(result.body));
      }
      const preview = await other("GET", `/api/plans/${crowded.id}`);
      assert.equal(preview.body.data.plan.participantCount, 50);
      assert.equal(preview.body.data.plan.canJoin, false);
      const response = await other("POST", `/api/plans/${crowded.id}/participants`);
      assert.equal(response.status, 409);
      assert.equal(response.body.error.code, "PLAN_FULL");
    } finally {
      await removeAccounts(extra);
      await owner("DELETE", `/api/plans/${crowded.id}`);
    }
  });

  test("rencana hanya ditemukan pesertanya di pencarian", async () => {
    const phrase = `rencanarahasia${RUN.replace(/\W/g, "")}`;
    const secret = await createPlan(owner, {
      title: `Rencana pencarian ${phrase}`,
      description: `Kata kunci ${phrase}`,
    });
    assert.equal((await attendee("POST", `/api/plans/${secret.id}/participants`)).status, 200);
    for (const call of [owner, attendee]) {
      let found = false;
      for (let attempt = 0; attempt < 30 && !found; attempt++) {
        const response = await call("GET", `/api/search?mode=keyword&q=${phrase}`);
        found = response.body.data.hits.some((hit) => hit.kind === "plan" && hit.id === secret.id);
        if (!found) await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      assert.ok(found, "peserta tidak menemukan rencananya");
    }
    for (const mode of ["keyword", "semantic", "hybrid"]) {
      for (const [who, call] of [
        ["C", other],
        ["tamu", guest],
      ]) {
        const response = await call(
          "GET",
          `/api/search?mode=${mode}&q=${encodeURIComponent(`rencana pencarian ${phrase}`)}`,
        );
        assert.equal(response.status, 200);
        const leaked = response.body.data.hits.filter(
          (hit) => hit.kind === "plan" || JSON.stringify(hit).includes(phrase),
        );
        assert.deepEqual(leaked, [], `${who} menemukan rencana dalam mode ${mode}`);
      }
    }
    const byKind = await other("GET", `/api/search?kind=plan&q=${phrase}`);
    assert.equal(byKind.status, 200);
    assert.deepEqual(byKind.body.data.hits, []);
    await owner("DELETE", `/api/plans/${secret.id}`);
  });

  test("catatan bisa dikaitkan dengan rencana yang diikuti, tidak dengan rencana orang lain", async () => {
    const note = await owner("POST", "/api/notes", { body: { title: "Bahan rencana", planId: plan.id } });
    assert.equal(note.status, 201, JSON.stringify(note.body));
    assert.equal(note.body.data.planTitle, "Rencana uji otomatis");
    const filtered = await owner("GET", `/api/notes?planId=${plan.id}`);
    assert.deepEqual(
      filtered.body.data.map((item) => item.id),
      [note.body.data.id],
    );
    // Mengubah tanpa planId membiarkan tautannya.
    const kept = await owner("PUT", `/api/notes/${note.body.data.id}`, { body: { title: "Bahan rencana", body: "x" } });
    assert.equal(kept.body.data.planId, plan.id);
    const foreign = await other("POST", "/api/notes", { body: { title: "Menyusup", planId: plan.id } });
    assert.equal(foreign.status, 404);
    assert.equal(foreign.body.error.code, "PLAN_NOT_FOUND");
    const both = await owner("POST", "/api/notes", {
      body: { title: "Dua tautan", planId: plan.id, eventId: UNKNOWN_ID },
    });
    assert.equal(both.status, 400);
  });

  test("menghapus rencana yang sudah ditetapkan dan menghapus akun pemilik rencana", async () => {
    const fixed = await owner("POST", `/api/plans/${otherPlan.id}/finalize`, {
      body: { slotId: otherPlan.slots[0].id, placeId: otherPlan.places[0].id },
    });
    assert.equal(fixed.status, 200);
    assert.equal((await owner("DELETE", `/api/plans/${otherPlan.id}`)).status, 204);
    assert.equal((await owner("GET", `/api/plans/${otherPlan.id}`)).status, 404);

    const [temp] = await tempAccounts(1, "pemilik");
    const tempPlan = await createPlan(temp, { title: "Rencana akun sementara" });
    assert.equal((await attendee("POST", `/api/plans/${tempPlan.id}/participants`)).status, 200);
    assert.equal(
      (
        await temp("POST", `/api/plans/${tempPlan.id}/finalize`, {
          body: { slotId: tempPlan.slots[0].id, placeId: tempPlan.places[0].id },
        })
      ).status,
      200,
    );
    assert.equal((await temp("DELETE", "/api/users/me")).status, 204);
    assert.equal((await attendee("GET", `/api/plans/${tempPlan.id}`)).status, 404);
    assert.ok(!(await attendee("GET", "/api/plans")).body.data.some((item) => item.id === tempPlan.id));
  });
});

describe("daftar tunggu", () => {
  /** Akun sementara yang sudah masuk; pemanggil menghapusnya. */
  async function tempAccount(label) {
    const call = client();
    const response = await call("POST", "/api/users", {
      body: { name: `Tunggu ${label}`, email: `uji-${RUN}-tunggu-${label}@example.test`, password: "rahasia-uji-123" },
    });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    return call;
  }

  test("acara penuh: antrean berurutan, pembatalan menaikkan yang pertama, kapasitas dinaikkan menaikkan berikutnya", async () => {
    const third = await tempAccount("c");
    try {
      const event = await createEvent({ title: "Acara antre", capacity: 1 });
      const path = `/api/events/${event.id}`;
      const held = await attendee("POST", `${path}/registrations`);
      assert.equal(held.body.data.status, "registered");

      const b = await other("POST", `${path}/registrations`);
      const c = await third("POST", `${path}/registrations`);
      assert.deepEqual([b.body.data.status, b.body.data.position], ["waitlisted", 1]);
      assert.deepEqual([c.body.data.status, c.body.data.position], ["waitlisted", 2]);
      assert.equal((await other("POST", `${path}/registrations`)).body.error.code, "ALREADY_WAITLISTED");
      assert.equal((await attendee("POST", `${path}/registrations`)).body.error.code, "ALREADY_REGISTERED");

      // Pemilik melihat antrean lengkap dengan email; akun lain hanya dirinya sendiri; tamu ditolak.
      const forOwner = await owner("GET", `${path}/waitlist`);
      assert.deepEqual(
        forOwner.body.data.map((entry) => entry.position),
        [1, 2],
      );
      assert.equal(forOwner.body.data[0].email, emailOf(2));
      const forOther = await other("GET", `${path}/waitlist`);
      assert.equal(forOther.body.data.length, 1);
      assert.equal(forOther.body.data[0].position, 1);
      assert.deepEqual((await attendee("GET", `${path}/waitlist`)).body.data, []);
      assert.equal((await guest("GET", `${path}/waitlist`)).status, 401);

      // Peserta membatalkan: yang pertama di antrean langsung terdaftar, yang kedua maju ke urutan 1.
      assert.equal((await attendee("DELETE", `${path}/registrations/${held.body.data.id}`)).status, 204);
      const registrations = await owner("GET", `${path}/registrations`);
      assert.deepEqual(
        registrations.body.data.map((item) => item.userId),
        [b.body.data.userId],
      );
      const queue = await owner("GET", `${path}/waitlist`);
      assert.deepEqual(
        queue.body.data.map((entry) => [entry.userId, entry.position]),
        [[c.body.data.userId, 1]],
      );

      // Kapasitas dinaikkan: yang menunggu naik tanpa menunggu pembatalan.
      const raised = await owner("PUT", path, { body: eventBody({ title: "Acara antre", capacity: 2 }) });
      assert.equal(raised.status, 200);
      assert.equal(raised.body.data.registeredCount, 2);
      assert.deepEqual((await owner("GET", `${path}/waitlist`)).body.data, []);
    } finally {
      await third("DELETE", "/api/users/me");
    }
  });

  test("keluar dari antrean: sendiri atau oleh pemilik, bukan oleh akun lain", async () => {
    const event = await createEvent({ title: "Acara antre keluar", capacity: 1 });
    const path = `/api/events/${event.id}`;
    assert.equal((await attendee("POST", `${path}/registrations`)).status, 201);
    const mine = (await other("POST", `${path}/registrations`)).body.data;
    assert.equal(mine.status, "waitlisted");

    assert.equal((await attendee("DELETE", `${path}/waitlist/${mine.id}`)).status, 403);
    assert.equal((await guest("DELETE", `${path}/waitlist/${mine.id}`)).status, 401);
    assert.equal((await other("DELETE", `${path}/waitlist/${mine.id}`)).status, 204);
    const again = await other("DELETE", `${path}/waitlist/${mine.id}`);
    assert.equal(again.status, 404);
    assert.equal(again.body.error.code, "WAITLIST_NOT_FOUND");

    const second = (await other("POST", `${path}/registrations`)).body.data;
    assert.equal((await owner("DELETE", `${path}/waitlist/${second.id}`)).status, 204);
    assert.deepEqual((await owner("GET", `${path}/waitlist`)).body.data, []);
  });

  test("menghapus akun peserta menaikkan yang menunggu", async () => {
    const holder = await tempAccount("d");
    const event = await createEvent({ title: "Acara antre akun", capacity: 1 });
    const path = `/api/events/${event.id}`;
    assert.equal((await holder("POST", `${path}/registrations`)).body.data.status, "registered");
    assert.equal((await other("POST", `${path}/registrations`)).body.data.status, "waitlisted");
    assert.equal((await holder("DELETE", "/api/users/me")).status, 204);
    const registrations = await owner("GET", `${path}/registrations`);
    assert.equal(registrations.body.data.length, 1);
    assert.deepEqual((await owner("GET", `${path}/waitlist`)).body.data, []);
  });

  test("acara yang sudah selesai tidak punya antrean", async () => {
    const event = await createEvent({
      title: "Acara antre lewat",
      startsAt: wib(-2, 8),
      endsAt: wib(-2, 10),
      capacity: 1,
    });
    const response = await other("POST", `/api/events/${event.id}/registrations`);
    assert.equal(response.body.error.code, "EVENT_ENDED");
  });
});

describe("kehadiran dan tiket", () => {
  test("tiket acak milik sendiri; tidak muncul di daftar peserta", async () => {
    const event = await createEvent({ title: "Acara tiket", capacity: 5 });
    const path = `/api/events/${event.id}`;
    assert.equal((await guest("GET", `${path}/ticket`)).status, 401);
    const before = await attendee("GET", `${path}/ticket`);
    assert.equal(before.status, 404);
    assert.equal(before.body.error.code, "REGISTRATION_NOT_FOUND");
    assert.equal((await attendee("GET", `/api/events/${UNKNOWN_ID}/ticket`)).body.error.code, "EVENT_NOT_FOUND");

    assert.equal((await attendee("POST", `${path}/registrations`)).status, 201);
    assert.equal((await other("POST", `${path}/registrations`)).status, 201);
    const mine = await attendee("GET", `${path}/ticket`);
    assert.equal(mine.status, 200);
    assert.match(mine.body.data.ticket, /^[0-9a-f]{32}$/);
    assert.equal(mine.body.data.checkedInAt, null);
    assert.match(
      mine.body.data.checkInUrl,
      new RegExp(`^https?://[^/]+/acara/${event.id}/hadir/${mine.body.data.ticket}$`),
    );
    const others = await other("GET", `${path}/ticket`);
    assert.notEqual(others.body.data.ticket, mine.body.data.ticket);

    // Kode tidak bocor lewat daftar peserta (publik) maupun lewat daftar milik pemilik.
    for (const call of [guest, attendee, owner]) {
      const list = await call("GET", `${path}/registrations`);
      assert.ok(!JSON.stringify(list.body).includes(mine.body.data.ticket));
      assert.ok(!JSON.stringify(list.body).includes(others.body.data.ticket));
    }
  });

  test("hanya pemilik yang mencatat hadir; dua kali tidak mengubah waktunya; bisa dibatalkan", async () => {
    const event = await createEvent({ title: "Acara hadir", capacity: 5 });
    const path = `/api/events/${event.id}`;
    const a = (await attendee("POST", `${path}/registrations`)).body.data;
    const b = (await other("POST", `${path}/registrations`)).body.data;
    const ticket = (await attendee("GET", `${path}/ticket`)).body.data.ticket;

    // Peserta (juga untuk dirinya sendiri) dan akun lain tidak boleh; tamu 401.
    for (const body of [{ ticket }, { registrationId: a.id }]) {
      assert.equal((await attendee("POST", `${path}/checkin`, { body })).status, 403);
      assert.equal((await other("POST", `${path}/checkin`, { body })).status, 403);
      assert.equal((await guest("POST", `${path}/checkin`, { body })).status, 401);
    }
    assert.equal((await attendee("GET", `${path}/attendance`)).status, 403);
    assert.equal((await guest("GET", `${path}/attendance`)).status, 401);

    const first = await owner("POST", `${path}/checkin`, { body: { ticket } });
    assert.equal(first.status, 200);
    assert.equal(first.body.data.alreadyCheckedIn, false);
    assert.equal(first.body.data.id, a.id);
    assert.ok(first.body.data.checkedInAt);
    const second = await owner("POST", `${path}/checkin`, { body: { ticket } });
    assert.equal(second.body.data.alreadyCheckedIn, true);
    assert.equal(second.body.data.checkedInAt, first.body.data.checkedInAt);
    assert.equal((await attendee("GET", `${path}/ticket`)).body.data.checkedInAt, first.body.data.checkedInAt);

    let attendance = (await owner("GET", `${path}/attendance`)).body.data;
    assert.deepEqual([attendance.total, attendance.checkedIn, attendance.rate], [2, 1, 50]);

    const byTap = await owner("POST", `${path}/checkin`, { body: { registrationId: b.id } });
    assert.equal(byTap.status, 200);
    attendance = (await owner("GET", `${path}/attendance`)).body.data;
    assert.deepEqual([attendance.checkedIn, attendance.rate], [2, 100]);

    const undone = await owner("DELETE", `${path}/checkin/${b.id}`);
    assert.equal(undone.status, 200);
    assert.equal(undone.body.data.checkedInAt, null);
    assert.equal((await other("DELETE", `${path}/checkin/${a.id}`)).status, 403);
    assert.equal((await owner("GET", `${path}/attendance`)).body.data.checkedIn, 1);
  });

  test("kode tiket salah, tiket acara lain, dan isian yang salah ditolak", async () => {
    const event = await createEvent({ title: "Acara hadir satu", capacity: 5 });
    const elsewhere = await createEvent({ title: "Acara hadir dua", capacity: 5 });
    await attendee("POST", `/api/events/${event.id}/registrations`);
    await attendee("POST", `/api/events/${elsewhere.id}/registrations`);
    const foreign = (await attendee("GET", `/api/events/${elsewhere.id}/ticket`)).body.data.ticket;
    const path = `/api/events/${event.id}`;

    const unknown = await owner("POST", `${path}/checkin`, { body: { ticket: "0".repeat(32) } });
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.error.code, "TICKET_NOT_FOUND");
    assert.equal((await owner("POST", `${path}/checkin`, { body: { ticket: foreign } })).status, 404);
    assert.equal((await owner("POST", `${path}/checkin`, { body: { ticket: "bukan-kode" } })).status, 400);
    assert.equal((await owner("POST", `${path}/checkin`, { body: {} })).status, 400);
    assert.equal(
      (await owner("POST", `${path}/checkin`, { body: { ticket: foreign, registrationId: UNKNOWN_ID } })).status,
      400,
    );
    const noRegistration = await owner("POST", `${path}/checkin`, { body: { registrationId: UNKNOWN_ID } });
    assert.equal(noRegistration.status, 404);
    assert.equal(noRegistration.body.error.code, "REGISTRATION_NOT_FOUND");
    assert.equal((await owner("POST", `/api/events/${UNKNOWN_ID}/checkin`, { body: { ticket: foreign } })).status, 404);
  });

  test("halaman konfirmasi hanya terbuka untuk pemilik; akun lain mendapat 404", async () => {
    const event = await createEvent({ title: "Acara halaman hadir", capacity: 5 });
    const path = `/api/events/${event.id}`;
    await attendee("POST", `${path}/registrations`);
    const ticket = (await attendee("GET", `${path}/ticket`)).body.data.ticket;
    const page = `/acara/${event.id}/hadir/${ticket}`;

    const asOwner = await owner("GET", page);
    assert.equal(asOwner.status, 200);
    assert.match(asOwner.body, /Peserta Uji/);
    assert.match(asOwner.body, /Acara halaman hadir/);
    // Membuka halaman (GET) tidak mencatat apa pun.
    assert.equal((await owner("GET", `${path}/attendance`)).body.data.checkedIn, 0);

    // Akun lain (juga peserta itu sendiri) mendapat status 404 sungguhan, dan tidak ada isi halaman yang bocor.
    for (const call of [attendee, other]) {
      for (const url of [page, `/acara/${event.id}/hadir`]) {
        const response = await call("GET", url);
        assert.equal(response.status, 404, url);
        assert.doesNotMatch(response.body, /Acara halaman hadir/);
      }
    }
    assert.equal((await owner("GET", `/acara/${UNKNOWN_ID}/hadir`)).status, 404);
    assert.equal((await owner("GET", `/acara/bukan-uuid/hadir/${ticket}`)).status, 404);
    // Kode yang salah: halamannya menampilkan "tidak ditemukan" dan tidak membuka data peserta mana pun.
    const wrong = await owner("GET", `/acara/${event.id}/hadir/${"1".repeat(32)}`);
    assert.doesNotMatch(wrong.body, /Acara halaman hadir/);
    const guestPage = await guest("GET", page);
    assert.match(guestPage.body, /Masuk/, "tamu diarahkan ke halaman masuk");
    assert.equal((await owner("GET", `/acara/${event.id}/hadir`)).status, 200);
  });

  test("halaman acara menampilkan kode QR hanya untuk pendaftar sendiri", async () => {
    const event = await createEvent({ title: "Acara QR", capacity: 5 });
    await attendee("POST", `/api/events/${event.id}/registrations`);
    const mine = await attendee("GET", `/acara/${event.id}`);
    assert.match(mine.body, /<svg[^>]*role="img"[^>]*aria-label="[^"]*Acara QR/);
    const ticket = (await attendee("GET", `/api/events/${event.id}/ticket`)).body.data.ticket;
    // Kode hanya ada di dalam gambar QR, tidak sebagai teks di halaman.
    assert.ok(!mine.body.includes(ticket));
    for (const call of [guest, other])
      assert.doesNotMatch((await call("GET", `/acara/${event.id}`)).body, /aria-label="Kode QR/);
  });
});

describe("perbaikan tinjauan rilis rencana", () => {
  test("terbitkan rencana sebagai acara: hanya pembuatnya, setelah ditetapkan, satu kali", async () => {
    const created = await owner("POST", "/api/plans", {
      body: {
        title: "Rencana terbit",
        slots: [{ startsAt: wib(14, 10), endsAt: wib(14, 12) }],
        places: [{ name: "Taman Terbit" }],
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const plan = created.body.data;
    const publish = (call, planId = plan.id) =>
      call("POST", "/api/events", {
        body: eventBody({ title: "Acara dari rencana", startsAt: wib(14, 10), endsAt: wib(14, 12), planId }),
      });
    try {
      // Belum ditetapkan: ditolak, dan tidak ada acara yang terbit.
      const early = await publish(owner);
      assert.equal(early.status, 409);
      assert.equal(early.body.error.code, "PLAN_NOT_FINAL");
      const fixed = await owner("POST", `/api/plans/${plan.id}/finalize`, {
        body: { slotId: plan.slots[0].id, placeId: plan.places[0].id },
      });
      assert.equal(fixed.status, 200, JSON.stringify(fixed.body));

      // Bukan peserta, peserta biasa, tamu, id salah, dan rencana yang tidak ada.
      const outsider = await publish(other);
      assert.equal(outsider.status, 403);
      assert.equal(outsider.body.error.code, "NOT_PLAN_MEMBER");
      assert.equal((await attendee("POST", `/api/plans/${plan.id}/participants`)).status, 200);
      const member = await publish(attendee);
      assert.equal(member.status, 403);
      assert.equal(member.body.error.code, "NOT_PLAN_OWNER");
      assert.equal((await publish(guest)).status, 401);
      assert.equal((await publish(owner, "bukan-uuid")).status, 400);
      assert.equal((await publish(owner, UNKNOWN_ID)).status, 404);
      // Penolakan tidak meninggalkan acara setengah jadi.
      const listed = (await guest("GET", "/api/events?when=upcoming")).body.data;
      assert.ok(!listed.some((event) => event.title === "Acara dari rencana"));

      const done = await publish(owner);
      assert.equal(done.status, 201, JSON.stringify(done.body));
      assert.equal(done.body.data.ownerId, plan.ownerId);
      assert.equal((await owner("GET", `/api/plans/${plan.id}`)).body.data.plan.eventId, done.body.data.id);
      const again = await publish(owner);
      assert.equal(again.status, 409);
      assert.equal(again.body.error.code, "PLAN_ALREADY_PUBLISHED");
      // Acara biasa (tanpa planId) tetap bisa dibuat seperti sebelumnya.
      assert.equal((await owner("POST", "/api/events", { body: eventBody() })).status, 201);
    } finally {
      await owner("DELETE", `/api/plans/${plan.id}`);
    }
  });

  test("pemeriksaan hak kehadiran (HEAD) dan pindai bersamaan", async () => {
    const event = await createEvent({ title: "Acara pindai bersamaan", capacity: 5 });
    const path = `/api/events/${event.id}`;
    await attendee("POST", `${path}/registrations`);
    const ticket = (await attendee("GET", `${path}/ticket`)).body.data.ticket;

    assert.equal((await owner("HEAD", `${path}/attendance`)).status, 204);
    assert.equal((await attendee("HEAD", `${path}/attendance`)).status, 403);
    assert.equal((await other("HEAD", `${path}/attendance`)).status, 403);
    assert.equal((await guest("HEAD", `${path}/attendance`)).status, 401);
    assert.equal((await owner("HEAD", `/api/events/${UNKNOWN_ID}/attendance`)).status, 404);
    assert.equal((await owner("HEAD", "/api/events/bukan-uuid/attendance")).status, 400);
    // Id halaman kehadiran yang bukan UUID langsung 404, termasuk yang berisi garis miring tersandi.
    assert.equal((await owner("GET", "/acara/..%2Fusers%2Fme/hadir")).status, 404);

    // Dua petugas memindai tiket yang sama bersamaan: hanya satu yang melapor hadir pertama.
    const scans = await Promise.all(
      Array.from({ length: 5 }, () => owner("POST", `${path}/checkin`, { body: { ticket } })),
    );
    for (const scan of scans) assert.equal(scan.status, 200, JSON.stringify(scan.body));
    assert.equal(scans.filter((scan) => scan.body.data.alreadyCheckedIn === false).length, 1);
    assert.equal(new Set(scans.map((scan) => scan.body.data.checkedInAt)).size, 1);
  });

  test("acara yang sudah selesai tidak menaikkan antrean", async () => {
    const event = await createEvent({ title: "Acara selesai antre", capacity: 1 });
    const path = `/api/events/${event.id}`;
    const held = (await attendee("POST", `${path}/registrations`)).body.data;
    assert.equal((await other("POST", `${path}/registrations`)).body.data.status, "waitlisted");
    const ended = await owner("PUT", path, {
      body: eventBody({ title: "Acara selesai antre", capacity: 1, startsAt: wib(-3, 9), endsAt: wib(-3, 11) }),
    });
    assert.equal(ended.status, 200, JSON.stringify(ended.body));
    assert.equal((await owner("DELETE", `${path}/registrations/${held.id}`)).status, 204);
    const waiting = (await other("GET", `${path}/waitlist`)).body.data;
    assert.equal(waiting.length, 1, "masih menunggu, tidak dipindahkan ke acara yang sudah selesai");
    assert.equal((await owner("GET", `${path}/attendance`)).body.data.total, 0);
  });
});

describe("kalender (.ics)", () => {
  test("acara: berkas iCalendar publik dengan waktu UTC dan baris terlipat", async () => {
    const title = `Acara kalender ${"panjang ".repeat(10)}`.trim();
    const event = await createEvent({
      title,
      // CR tunggal dan karakter kendali tidak boleh membuka baris properti baru di berkas kalender.
      description: "Bawa kartu; datang, tepat waktu.\rATTACH:https://contoh.test/x\u0007\nBaris dua",
      location: "Gedung A, Lantai 2",
    });
    const response = await guest("GET", `/api/events/${event.id}/ics`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /^text\/calendar/);
    assert.match(response.headers.get("content-disposition"), /^attachment; filename="acara-kalender-panjang.*\.ics"$/);
    const body = response.body;
    assert.ok(body.startsWith("BEGIN:VCALENDAR\r\n") && body.endsWith("END:VCALENDAR\r\n"));
    const start = new Date(`${wib(10, 13)}:00+07:00`).toISOString().replace(/[-:]/g, "").replace(".000", "");
    const end = new Date(`${wib(10, 15)}:00+07:00`).toISOString().replace(/[-:]/g, "").replace(".000", "");
    assert.ok(body.includes(`\r\nDTSTART:${start}\r\n`), body);
    assert.ok(body.includes(`\r\nDTEND:${end}\r\n`));
    assert.ok(body.includes(`\r\nUID:acara-${event.id}@kumpul\r\n`));
    assert.ok(body.includes("LOCATION:Gedung A\\, Lantai 2"));
    assert.ok(body.includes("Bawa kartu\\; datang\\, tepat waktu."), body);
    const unfolded = body.replace(/\r\n /g, "");
    assert.ok(unfolded.includes("tepat waktu.\\nATTACH:https://contoh.test/x\\nBaris dua"), unfolded);
    assert.ok(!/[\x00-\x08\x0b-\x1f\x7f]/.test(body.replace(/\r\n/g, "")), "tidak ada karakter kendali selain CRLF");
    assert.ok(!unfolded.split("\r\n").some((line) => line.startsWith("ATTACH")));
    // Setiap baris paling banyak 75 byte; setelah dilepas lipatannya, judul utuh.
    for (const line of body.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75, line);
    assert.ok(body.replace(/\r\n /g, "").includes(`SUMMARY:${title}`));
    assert.equal((await guest("GET", `/api/events/${UNKNOWN_ID}/ics`)).status, 404);
    assert.equal((await guest("GET", "/api/events/bukan-uuid/ics")).status, 400);
  });

  test("rencana: hanya peserta, hanya setelah ditetapkan", async () => {
    const created = await owner("POST", "/api/plans", {
      body: {
        title: "Rencana kalender",
        slots: [{ startsAt: wib(12, 19), endsAt: wib(12, 21) }],
        places: [{ name: "Kafe Uji", detail: "Lantai dua" }],
      },
    });
    assert.equal(created.status, 201);
    const plan = created.body.data;
    const path = `/api/plans/${plan.id}/ics`;

    assert.equal((await guest("GET", path)).status, 401);
    assert.equal((await other("GET", path)).status, 403);
    assert.equal((await other("GET", `/api/plans/${UNKNOWN_ID}/ics`)).status, 404);
    const open = await owner("GET", path);
    assert.equal(open.status, 409);
    assert.equal(open.body.error.code, "PLAN_NOT_FINAL");

    const fixed = await owner("POST", `/api/plans/${plan.id}/finalize`, {
      body: { slotId: plan.slots[0].id, placeId: plan.places[0].id },
    });
    assert.equal(fixed.status, 200, JSON.stringify(fixed.body));
    assert.equal((await other("GET", path)).status, 403, "bukan peserta, jadi tetap ditolak");
    const ics = await owner("GET", path);
    assert.equal(ics.status, 200);
    assert.match(ics.headers.get("content-type"), /^text\/calendar/);
    assert.ok(ics.body.includes("SUMMARY:Rencana kalender"));
    assert.ok(ics.body.includes("LOCATION:Kafe Uji\\, Lantai dua"));
    const start = new Date(`${wib(12, 19)}:00+07:00`).toISOString().replace(/[-:]/g, "").replace(".000", "");
    assert.ok(ics.body.includes(`DTSTART:${start}`));
    assert.equal((await attendee("GET", path)).status, 403, "belum bergabung");
    assert.equal((await attendee("POST", `/api/plans/${plan.id}/participants`)).status, 200);
    assert.equal((await attendee("GET", path)).status, 200);
    await owner("DELETE", `/api/plans/${plan.id}`);
  });
});

describe("draf AI", () => {
  test("tamu ditolak; isian divalidasi; tanpa kunci API fitur mati dengan jelas", async () => {
    const valid = { kind: "event", title: "Futsal Sabtu sore", points: "bawa sepatu" };
    assert.equal((await guest("POST", "/api/ai/draft", { body: valid })).status, 401);
    assert.equal((await owner("POST", "/api/ai/draft", { body: "{" })).status, 400);

    const kind = await owner("POST", "/api/ai/draft", { body: { ...valid, kind: "catatan" } });
    assert.equal(kind.status, 400);
    assert.ok(kind.body.error.fields.kind);
    const short = await owner("POST", "/api/ai/draft", { lang: "en", body: { ...valid, title: "ab" } });
    assert.equal(short.status, 400);
    assert.equal(short.body.error.fields.title, "Title must be at least 3 characters.");
    const long = await owner("POST", "/api/ai/draft", { body: { ...valid, points: "x".repeat(1001) } });
    assert.equal(long.status, 400);
    assert.ok(long.body.error.fields.points);

    // Uji ini juga dijalankan ke produksi: jangan pernah memanggil model sungguhan dari sini.
    const health = await guest("GET", "/api/health");
    if (health.body.ai === "on") return;
    const response = await owner("POST", "/api/ai/draft", { body: valid });
    assert.equal(response.status, 503);
    assert.equal(response.body.error.code, "AI_UNAVAILABLE");
    // Tanpa AI, kuota tidak terpakai.
    assert.equal((await owner("GET", "/api/ai/quota")).body.data.used, 0);
  });

  test("dokumentasi API memuat endpoint baru dalam dua bahasa", async () => {
    for (const lang of ["id", "en"]) {
      const spec = (await guest("GET", `/api/openapi.json?lang=${lang}`)).body;
      for (const path of [
        "/api/ai/draft",
        "/api/events/{id}/ics",
        "/api/plans/{id}/ics",
        "/api/events/{id}/waitlist",
        "/api/events/{id}/waitlist/{entryId}",
        "/api/events/{id}/ticket",
        "/api/events/{id}/attendance",
        "/api/events/{id}/checkin",
        "/api/events/{id}/checkin/{registrationId}",
      ]) {
        assert.ok(spec.paths[path], `${lang}: ${path}`);
      }
    }
  });
});
