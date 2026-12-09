import { dictionaries, type Lang } from "@/i18n";
import type { ErrorCode } from "@/i18n/id";

// Spesifikasi OpenAPI 3.1 untuk REST API Kumpul, dalam bahasa Indonesia atau Inggris.
// Dipakai halaman /api/docs dan bisa diunduh dari /api/openapi.json.
// Kalau menambah atau mengubah endpoint, ubah juga file ini.

export type OpenApiDocument = ReturnType<typeof buildOpenApi>;

export function buildOpenApi(lang: Lang) {
  const t = dictionaries[lang];
  const L = (id: string, en: string) => (lang === "id" ? id : en);

  const uuidParam = (name: string, description: string) => ({
    name,
    in: "path",
    required: true,
    description,
    schema: { type: "string", format: "uuid" },
  });

  const errorResponse = (description: string, code: ErrorCode, values: Record<string, string> = {}) => ({
    description,
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/Error" },
        example: {
          error: { code, message: t.errors[code].replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match) },
        },
      },
    },
  });

  const dataOf = (schema: object) => ({ type: "object", required: ["data"], properties: { data: schema } });
  const ok = (description: string, schema: object, example?: unknown) => ({
    description,
    content: { "application/json": { schema: dataOf(schema), ...(example ? { example: { data: example } } : {}) } },
  });
  const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
  const auth = [{ session: [] }];

  const validation = {
    description: L(
      "Isian tidak valid; `fields` berisi pesan per isian.",
      "Invalid input; `fields` holds a message per field.",
    ),
    content: {
      "application/json": {
        schema: ref("Error"),
        example: {
          error: {
            code: "VALIDATION_ERROR",
            message: t.errors.VALIDATION_ERROR,
            fields: { title: t.validation.min.replace("{label}", t.fields.title).replace("{min}", "3") },
          },
        },
      },
    },
  };
  const unauthorized = errorResponse(L("Belum masuk.", "Not logged in."), "UNAUTHORIZED");
  const notOwner = errorResponse(
    L("Bukan pemilik acara ini dan bukan admin.", "Neither this event's owner nor an admin."),
    "NOT_EVENT_OWNER",
  );
  const eventNotFound = errorResponse(L("Acara tidak ditemukan.", "Event not found."), "EVENT_NOT_FOUND");
  const noteNotFound = errorResponse(L("Catatan tidak ditemukan.", "Note not found."), "NOTE_NOT_FOUND");
  const noteEventNotFound = errorResponse(
    L("Acara pada eventId tidak ditemukan.", "The event in eventId was not found."),
    "EVENT_NOT_FOUND",
  );
  const noteOrEventNotFound = errorResponse(
    L(
      "Catatan tidak ditemukan (NOTE_NOT_FOUND), atau acara pada eventId tidak ditemukan (EVENT_NOT_FOUND).",
      "The note was not found (NOTE_NOT_FOUND), or the event in eventId was not found (EVENT_NOT_FOUND).",
    ),
    "NOTE_NOT_FOUND",
  );
  const invalidId = errorResponse(L("ID bukan UUID.", "The ID is not a UUID."), "INVALID_ID", {
    label: t.fields.eventId,
  });

  const planNotFound = errorResponse(L("Rencana tidak ditemukan.", "Plan not found."), "PLAN_NOT_FOUND");
  const notPlanMember = errorResponse(
    L("Akun ini belum bergabung dengan rencana.", "This account has not joined the plan."),
    "NOT_PLAN_MEMBER",
  );
  const notPlanOwner = errorResponse(
    L("Hanya pembuat rencana yang boleh.", "Only the plan's creator may do this."),
    "NOT_PLAN_OWNER",
  );
  const planClosed = errorResponse(
    L("Rencana sudah ditetapkan; buka kembali dulu.", "The plan has been fixed; reopen it first."),
    "PLAN_CLOSED",
  );
  const planTag = [L("Rencana", "Plans")];
  const attendanceTag = [L("Kehadiran", "Attendance")];
  const planParam = uuidParam("id", t.fields.planId);
  const memberOrPreview = L(
    "Peserta (termasuk pembuatnya) mengelola rencana; yang lain hanya melihat pratinjau lewat tautan.",
    "Participants (including the creator) work on the plan; others only see a preview through the link.",
  );
  const planBody = (schema: object, example?: unknown) => ({
    required: true,
    content: { "application/json": { schema, ...(example ? { example } : {}) } },
  });

  const eventExample = {
    title: L("Main Futsal Mingguan", "Weekly futsal"),
    host: L("Komunitas Futsal Senayan", "Senayan futsal group"),
    description: L(
      "Futsal santai untuk semua tingkat. Bawa sepatu futsal.",
      "Casual futsal for all levels. Bring futsal shoes.",
    ),
    location: L("Lapangan Futsal Gelora, Jakarta Pusat", "Gelora futsal court, Central Jakarta"),
    startsAt: "2026-11-05T13:00",
    endsAt: "2026-11-05T16:00",
    capacity: 30,
  };
  const userExample = {
    id: "5b0c9a1e-2f4d-4c1b-8e7a-6d3f2a1b0c9d",
    name: "Budi Santoso",
    email: "budi@example.com",
    isAdmin: false,
  };

  return {
    openapi: "3.1.0",
    info: {
      title: "Kumpul API",
      version: "2.0.0",
      description: L(
        [
          '- Respons sukses berbentuk `{ "data": ... }`, respons gagal `{ "error": { "code", "message", "fields" } }`.',
          "- Jam tanpa zona waktu (`2026-11-05T13:00`) dibaca sebagai WIB. Jam dengan zona waktu (`2026-11-05T06:00:00Z`) juga diterima. Respons selalu dalam UTC.",
          "- Login memakai cookie sesi HttpOnly `kumpul_session` dari `POST /api/session` atau `POST /api/users`. Dari terminal: `curl -c cookie.txt ...`, lalu `curl -b cookie.txt ...`.",
          "- Pesan error mengikuti bahasa pengguna: cookie `kumpul_lang` (`id` atau `en`), atau header `Accept-Language`.",
        ].join("\n"),
        [
          '- Successful responses look like `{ "data": ... }`, failed ones like `{ "error": { "code", "message", "fields" } }`.',
          "- Times without a time zone (`2026-11-05T13:00`) are read as WIB (UTC+7). Times with a zone (`2026-11-05T06:00:00Z`) are accepted too. Responses are always in UTC.",
          "- Login uses the HttpOnly session cookie `kumpul_session` from `POST /api/session` or `POST /api/users`. From a terminal: `curl -c cookie.txt ...`, then `curl -b cookie.txt ...`.",
          "- Error messages follow the user's language: the `kumpul_lang` cookie (`id` or `en`), or the `Accept-Language` header.",
        ].join("\n"),
      ),
    },
    tags: [
      {
        name: "Health",
        description: L(
          "Status layanan untuk healthcheck dan pemantauan.",
          "Service status for healthchecks and monitoring.",
        ),
      },
      {
        name: L("Akun", "Accounts"),
        description: L("Daftar, masuk, keluar, dan hapus akun.", "Sign up, log in, log out and delete an account."),
      },
      {
        name: L("Acara", "Events"),
        description: L("Membuat, menampilkan, mengubah, dan menghapus acara.", "Create, list, edit and delete events."),
      },
      {
        name: L("Pendaftaran", "Registrations"),
        description: L("Mendaftar ke acara dan membatalkannya.", "Register for events and cancel registrations."),
      },
      {
        name: L("Catatan", "Notes"),
        description: L(
          "Catatan pribadi. Hanya pemiliknya yang bisa membaca atau mengubahnya; aturan ini ditegakkan database (row level security).",
          "Private notes. Only their owner can read or change them; the database enforces this (row level security).",
        ),
      },
      {
        name: L("Cari dan Tanya", "Search and ask"),
        description: L(
          "Pencarian kata kunci dan makna, acara serupa, dan jawaban AI dengan sumber.",
          "Keyword and meaning search, similar events, and AI answers with sources.",
        ),
      },
      {
        name: L("Kehadiran", "Attendance"),
        description: L(
          "Daftar tunggu acara penuh, tiket dengan kode QR, dan pencatatan kehadiran oleh pemilik acara.",
          "The waitlist of a full event, tickets with a QR code, and check-in by the event's owner.",
        ),
      },
      {
        name: L("Rencana", "Plans"),
        description: L(
          "Mencari waktu dan tempat bersama: pembuat mengusulkan waktu, peserta yang bergabung lewat tautan menjawab bisa, mungkin, atau tidak, memilih tempat, lalu pembuat menetapkannya. Hanya peserta yang melihat isinya; aturan ini ditegakkan database (row level security).",
          "Find a time and place together: the creator proposes times, participants who join through the link answer yes, maybe or no and vote for places, then the creator fixes the result. Only participants see the content; the database enforces this (row level security).",
        ),
      },
    ],
    paths: {
      "/api/health": {
        get: {
          tags: ["Health"],
          summary: L("Cek web dan database", "Check web and database"),
          responses: {
            200: {
              description: L("Web dan database sehat.", "Web and database are healthy."),
              content: { "application/json": { schema: ref("Health") } },
            },
            503: {
              description: L(
                "Web jalan, tetapi database tidak bisa dihubungi.",
                "Web is up, but the database cannot be reached.",
              ),
              content: {
                "application/json": {
                  schema: ref("Health"),
                  example: {
                    status: "error",
                    web: "up",
                    database: "down",
                    environment: "production",
                    uptimeSeconds: 120,
                    time: "2026-10-21T06:00:00.000Z",
                  },
                },
              },
            },
          },
        },
      },
      "/api/users": {
        post: {
          tags: [L("Akun", "Accounts")],
          summary: L("Buat akun", "Create an account"),
          description: L(
            "Membuat akun lalu langsung masuk (cookie sesi dipasang).",
            "Creates an account and logs in (sets the session cookie).",
          ),
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: ref("RegisterInput"),
                example: { name: "Budi Santoso", email: "budi@example.com", password: "rahasia-123" },
              },
            },
          },
          responses: {
            201: ok(
              L("Akun dibuat.", "Account created."),
              { type: "object", properties: { user: ref("User") } },
              { user: userExample },
            ),
            400: validation,
            409: errorResponse(L("Email sudah dipakai.", "The email is already used."), "EMAIL_TAKEN"),
          },
        },
      },
      "/api/users/me": {
        delete: {
          tags: [L("Akun", "Accounts")],
          summary: L("Hapus akun sendiri", "Delete your account"),
          description: L(
            "Acara, pendaftaran, dan sesi milik akun ini ikut terhapus.",
            "The account's events, registrations and sessions are deleted with it.",
          ),
          security: auth,
          responses: { 204: { description: L("Akun dihapus.", "Account deleted.") }, 401: unauthorized },
        },
      },
      "/api/session": {
        get: {
          tags: [L("Akun", "Accounts")],
          summary: L("Akun yang sedang masuk", "Current account"),
          responses: {
            200: ok(
              L("Akun yang sedang masuk, atau null.", "The logged-in account, or null."),
              { type: "object", properties: { user: { anyOf: [ref("User"), { type: "null" }] } } },
              { user: userExample },
            ),
          },
        },
        post: {
          tags: [L("Akun", "Accounts")],
          summary: L("Masuk", "Log in"),
          description: L(
            "Memasang cookie HttpOnly `kumpul_session` yang berlaku 30 hari.",
            "Sets the HttpOnly `kumpul_session` cookie, valid for 30 days.",
          ),
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: ref("LoginInput"),
                example: { email: "budi@example.com", password: "rahasia-123" },
              },
            },
          },
          responses: {
            200: ok(
              L("Berhasil masuk.", "Logged in."),
              { type: "object", properties: { user: ref("User") } },
              { user: userExample },
            ),
            400: validation,
            401: errorResponse(L("Email atau password salah.", "Wrong email or password."), "INVALID_CREDENTIALS"),
          },
        },
        delete: {
          tags: [L("Akun", "Accounts")],
          summary: L("Keluar", "Log out"),
          description: L(
            "Sesi dihapus dari database dan cookie dihapus.",
            "The session is deleted from the database and the cookie is cleared.",
          ),
          responses: { 204: { description: L("Sudah keluar.", "Logged out.") } },
        },
      },
      "/api/me/events": {
        get: {
          tags: [L("Akun", "Accounts")],
          summary: L("Acara saya", "My events"),
          description: L(
            "Acara yang diselenggarakan dan yang diikuti akun yang sedang masuk.",
            "Events the logged-in account organises and attends.",
          ),
          security: auth,
          responses: {
            200: ok(L("Dua daftar acara.", "Two lists of events."), {
              type: "object",
              properties: {
                organizing: { type: "array", items: ref("Event") },
                attending: { type: "array", items: ref("Event") },
              },
            }),
            401: unauthorized,
          },
        },
      },
      "/api/events": {
        get: {
          tags: [L("Acara", "Events")],
          summary: L("Daftar acara", "List events"),
          parameters: [
            {
              name: "when",
              in: "query",
              description: L(
                "upcoming = belum selesai (termasuk yang sedang berlangsung), past = sudah selesai.",
                "upcoming = not ended yet (including events in progress), past = ended.",
              ),
              schema: { type: "string", enum: ["upcoming", "past", "all"], default: "all" },
            },
          ],
          responses: {
            200: ok(L("Daftar acara, urut dari yang paling dekat.", "Events, nearest first."), {
              type: "array",
              items: ref("Event"),
            }),
            400: errorResponse(L("Nilai when tidak dikenal.", "Unknown when value."), "INVALID_FILTER"),
          },
        },
        post: {
          tags: [L("Acara", "Events")],
          summary: L("Buat acara", "Create an event"),
          description: L(
            "Akun yang sedang masuk menjadi pemilik acara. Dengan `planId`, acara diterbitkan dari rencana yang sudah ditetapkan milik akun itu, dan rencananya menautkan ke acara ini (satu rencana satu acara).",
            "The logged-in account becomes the event's owner. With `planId`, the event is published from a fixed plan this account created, and the plan links to it (one event per plan).",
          ),
          security: auth,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  allOf: [
                    ref("EventInput"),
                    {
                      type: "object",
                      properties: { planId: { type: "string", format: "uuid", description: t.fields.planId } },
                    },
                  ],
                },
                example: eventExample,
              },
            },
          },
          responses: {
            201: ok(
              L(
                "Acara dibuat. Header Location berisi alamatnya.",
                "Event created. The Location header holds its address.",
              ),
              ref("Event"),
            ),
            400: validation,
            401: unauthorized,
            403: notPlanOwner,
            404: planNotFound,
            409: errorResponse(
              L(
                "Rencana belum ditetapkan, atau sudah diterbitkan.",
                "The plan is not fixed yet, or already published.",
              ),
              "PLAN_ALREADY_PUBLISHED",
            ),
          },
        },
      },
      "/api/events/{id}": {
        parameters: [uuidParam("id", t.fields.eventId)],
        get: {
          tags: [L("Acara", "Events")],
          summary: L("Detail acara", "Get an event"),
          responses: { 200: ok(L("Detail acara.", "The event."), ref("Event")), 400: invalidId, 404: eventNotFound },
        },
        put: {
          tags: [L("Acara", "Events")],
          summary: L("Ubah acara", "Update an event"),
          description: L(
            "Hanya pemilik acara atau admin. Semua isian dikirim ulang.",
            "Owner or admin only. Send every field again.",
          ),
          security: auth,
          requestBody: {
            required: true,
            content: { "application/json": { schema: ref("EventInput"), example: eventExample } },
          },
          responses: {
            200: ok(L("Acara setelah diubah.", "The updated event."), ref("Event")),
            400: validation,
            401: unauthorized,
            403: notOwner,
            404: eventNotFound,
            409: errorResponse(
              L("Kapasitas lebih kecil dari jumlah peserta.", "Capacity below the number of attendees."),
              "CAPACITY_BELOW_REGISTERED",
              { count: "3" },
            ),
          },
        },
        delete: {
          tags: [L("Acara", "Events")],
          summary: L("Hapus acara", "Delete an event"),
          description: L(
            "Hanya pemilik acara atau admin. Pendaftarnya ikut terhapus.",
            "Owner or admin only. Its registrations are deleted too.",
          ),
          security: auth,
          responses: {
            204: { description: L("Acara dihapus.", "Event deleted.") },
            401: unauthorized,
            403: notOwner,
            404: eventNotFound,
          },
        },
      },
      "/api/events/{id}/registrations": {
        parameters: [uuidParam("id", t.fields.eventId)],
        get: {
          tags: [L("Pendaftaran", "Registrations")],
          summary: L("Daftar peserta", "List attendees"),
          description: L(
            "Email lengkap hanya untuk pemilik acara dan admin; yang lain melihat versi disamarkan.",
            "Full emails for the event's owner and admins only; others see a masked version.",
          ),
          responses: {
            200: ok(L("Peserta, urut dari yang paling awal mendaftar.", "Attendees, earliest first."), {
              type: "array",
              items: ref("Registration"),
            }),
            404: eventNotFound,
          },
        },
        post: {
          tags: [L("Pendaftaran", "Registrations")],
          summary: L("Daftar ke acara", "Register for an event"),
          description: L(
            "Akun yang sedang masuk mendaftarkan dirinya. Tanpa body. Kalau acaranya penuh, akun masuk daftar tunggu (`status` waitlisted, dengan `position`) dan naik otomatis menjadi peserta saat ada yang membatalkan, kapasitas dinaikkan, atau akun peserta dihapus.",
            "The logged-in account registers itself. No body. If the event is full the account joins the waitlist (`status` waitlisted, with `position`) and moves up to a registration automatically when someone cancels, the capacity is raised or an attendee's account is deleted.",
          ),
          security: auth,
          responses: {
            201: ok(
              L("Terdaftar, atau masuk daftar tunggu.", "Registered, or on the waitlist."),
              ref("RegistrationResult"),
            ),
            401: unauthorized,
            404: eventNotFound,
            409: errorResponse(
              L(
                "Sudah terdaftar (ALREADY_REGISTERED), sudah di daftar tunggu (ALREADY_WAITLISTED), atau acara sudah selesai (EVENT_ENDED).",
                "Already registered (ALREADY_REGISTERED), already waitlisted (ALREADY_WAITLISTED) or the event ended (EVENT_ENDED).",
              ),
              "ALREADY_REGISTERED",
            ),
          },
        },
      },
      "/api/notes": {
        get: {
          tags: [L("Catatan", "Notes")],
          summary: L("Catatan saya", "My notes"),
          security: auth,
          parameters: [
            {
              name: "eventId",
              in: "query",
              description: L("Hanya catatan untuk acara ini.", "Only notes for this event."),
              schema: { type: "string", format: "uuid" },
            },
            {
              name: "planId",
              in: "query",
              description: L("Hanya catatan untuk rencana ini.", "Only notes for this plan."),
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            200: ok(L("Catatan milik akun ini, terbaru dulu.", "This account's notes, newest first."), {
              type: "array",
              items: ref("Note"),
            }),
            401: unauthorized,
          },
        },
        post: {
          tags: [L("Catatan", "Notes")],
          summary: L("Buat catatan", "Create a note"),
          security: auth,
          requestBody: { required: true, content: { "application/json": { schema: ref("NoteInput") } } },
          responses: {
            201: ok(L("Catatan dibuat.", "Note created."), ref("Note")),
            400: validation,
            401: unauthorized,
            404: noteEventNotFound,
          },
        },
      },
      "/api/notes/{id}": {
        parameters: [uuidParam("id", t.fields.noteId)],
        get: {
          tags: [L("Catatan", "Notes")],
          summary: L("Detail catatan", "Get a note"),
          description: L(
            "Catatan akun lain dijawab 404, bukan 403, supaya keberadaannya tidak terungkap.",
            "Another account's note answers 404, not 403, so its existence is not revealed.",
          ),
          security: auth,
          responses: { 200: ok(L("Catatan.", "The note."), ref("Note")), 401: unauthorized, 404: noteNotFound },
        },
        put: {
          tags: [L("Catatan", "Notes")],
          summary: L("Ubah catatan", "Update a note"),
          security: auth,
          requestBody: { required: true, content: { "application/json": { schema: ref("NoteInput") } } },
          responses: {
            200: ok(L("Catatan setelah diubah.", "The updated note."), ref("Note")),
            400: validation,
            401: unauthorized,
            404: noteOrEventNotFound,
          },
        },
        delete: {
          tags: [L("Catatan", "Notes")],
          summary: L("Hapus catatan", "Delete a note"),
          security: auth,
          responses: {
            204: { description: L("Catatan dihapus.", "Note deleted.") },
            401: unauthorized,
            404: noteNotFound,
          },
        },
      },
      "/api/search": {
        get: {
          tags: [L("Cari dan Tanya", "Search and ask")],
          summary: L("Cari acara dan catatan", "Search events and notes"),
          description: L(
            "Tamu hanya menemukan acara publik; akun yang masuk juga menemukan catatannya sendiri dan rencana yang diikutinya. `mode` di respons menyebut mode yang benar-benar dipakai (keyword bila layanan embedding mati).",
            "Guests find public events only; a logged-in account also finds its own notes and the plans it takes part in. `mode` in the response is the mode actually used (keyword when the embedding service is down).",
          ),
          parameters: [
            { name: "q", in: "query", required: true, schema: { type: "string", minLength: 1, maxLength: 200 } },
            { name: "kind", in: "query", schema: { type: "string", enum: ["event", "note", "plan"] } },
            {
              name: "mode",
              in: "query",
              schema: { type: "string", enum: ["keyword", "semantic", "hybrid"], default: "hybrid" },
            },
            {
              name: "min",
              in: "query",
              description: L("Ambang kemiripan makna 0-1 (untuk evaluasi).", "Similarity floor 0-1 (for evaluation)."),
              schema: { type: "number", minimum: 0, maximum: 1 },
            },
            {
              name: "kw",
              in: "query",
              description: L(
                "Bobot kata kunci 0-1 dalam fusi (untuk evaluasi).",
                "Keyword weight 0-1 in the fusion (for evaluation).",
              ),
              schema: { type: "number", minimum: 0, maximum: 1 },
            },
          ],
          responses: {
            200: ok(L("Hasil pencarian.", "Search results."), ref("SearchResult")),
            400: validation,
          },
        },
      },
      "/api/events/{id}/similar": {
        parameters: [uuidParam("id", t.fields.eventId)],
        get: {
          tags: [L("Cari dan Tanya", "Search and ask")],
          summary: L("Acara serupa", "Similar events"),
          description: L(
            "Paling banyak 3 acara mendatang yang maknanya paling mirip.",
            "Up to 3 upcoming events closest in meaning.",
          ),
          responses: {
            200: ok(L("Acara serupa.", "Similar events."), { type: "array", items: { type: "object" } }),
            400: invalidId,
          },
        },
      },
      "/api/ask": {
        post: {
          tags: [L("Cari dan Tanya", "Search and ask")],
          summary: L("Tanya (jawaban AI dengan sumber)", "Ask (AI answer with sources)"),
          description: L(
            "Menjawab dari acara yang boleh dilihat penanya, dan catatan pribadinya hanya bila `includeNotes` true. Pertanyaan dan teks sumber yang cocok dikirim ke penyedia AI. Jawaban berupa Server-Sent Events: `sources`, `text`, `citation`, `refusal`, `truncated`, `error`, `done`. Kuota harian per akun dan total.",
            "Answers from events the asker may see, and their private notes only when `includeNotes` is true. The question and the matching source text are sent to an AI provider. The answer is Server-Sent Events: `sources`, `text`, `citation`, `refusal`, `truncated`, `error`, `done`. Daily quota per account and in total.",
          ),
          security: auth,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["question"],
                  properties: {
                    question: { type: "string", minLength: 1, maxLength: 500 },
                    includeNotes: { type: "boolean", default: false },
                  },
                },
                example: {
                  question: L("Acara olahraga apa saja minggu ini?", "Any sports events this week?"),
                  includeNotes: false,
                },
              },
            },
          },
          responses: {
            200: {
              description: L("Aliran jawaban.", "Answer stream."),
              content: { "text/event-stream": { schema: { type: "string" } } },
            },
            400: validation,
            401: unauthorized,
            403: errorResponse(L("Permintaan dari situs lain.", "Request from another site."), "FORBIDDEN_ORIGIN"),
            429: errorResponse(
              L("Kuota harian habis (atau AI_BUSY: kuota total).", "Daily quota used up (or AI_BUSY: total quota)."),
              "AI_QUOTA_EXCEEDED",
            ),
            503: errorResponse(L("Fitur AI sedang tidak aktif.", "The AI feature is off."), "AI_UNAVAILABLE"),
          },
        },
      },
      "/api/ai/quota": {
        get: {
          tags: [L("Cari dan Tanya", "Search and ask")],
          summary: L("Sisa kuota Tanya hari ini", "Remaining ask quota today"),
          security: auth,
          responses: {
            200: ok(L("Kuota.", "Quota."), {
              type: "object",
              properties: {
                enabled: { type: "boolean" },
                limit: { type: "integer" },
                used: { type: "integer" },
                remaining: { type: "integer" },
              },
            }),
            401: unauthorized,
          },
        },
      },
      "/api/plans": {
        get: {
          tags: planTag,
          summary: L("Rencana saya", "My plans"),
          description: L(
            "Rencana yang diikuti akun ini, termasuk buatannya sendiri: yang terbuka dulu. `unansweredCount` = waktu yang belum dijawab.",
            "Plans this account takes part in, including its own: open ones first. `unansweredCount` = times not answered yet.",
          ),
          security: auth,
          responses: {
            200: ok(L("Daftar rencana.", "Plans."), { type: "array", items: ref("PlanSummary") }),
            401: unauthorized,
          },
        },
        post: {
          tags: planTag,
          summary: L("Buat rencana", "Create a plan"),
          description: L(
            "1-12 usulan waktu dan 0-12 usulan tempat. Pembuatnya otomatis menjadi peserta. Bagikan alamat `/rencana/{id}` supaya orang lain bisa bergabung.",
            "1-12 proposed times and 0-12 proposed places. The creator becomes a participant. Share `/rencana/{id}` so others can join.",
          ),
          security: auth,
          requestBody: planBody(ref("PlanInput"), {
            title: L("Futsal bulan depan", "Futsal next month"),
            description: L("Cari malam yang cocok untuk sewa lapangan.", "Find an evening that suits everyone."),
            slots: [
              { startsAt: "2026-11-05T19:00", endsAt: "2026-11-05T21:00" },
              { startsAt: "2026-11-07T19:00", endsAt: "2026-11-07T21:00" },
            ],
            places: [{ name: L("Lapangan Futsal Gelora", "Gelora futsal court"), detail: "" }],
          }),
          responses: {
            201: ok(L("Rencana dibuat.", "Plan created."), ref("Plan")),
            400: validation,
            401: unauthorized,
            409: errorResponse(
              L("Waktu yang sama diusulkan dua kali.", "The same time was proposed twice."),
              "SLOT_EXISTS",
            ),
          },
        },
      },
      "/api/plans/{id}": {
        parameters: [planParam],
        get: {
          tags: planTag,
          summary: L("Detail atau pratinjau rencana", "Get a plan or its preview"),
          description: L(
            'Peserta mendapat `{ access: "member", plan: Plan }` dengan jumlah jawaban per waktu, waktu terbaik, suara per tempat, dan peserta. Selain peserta, termasuk tamu, mendapat `{ access: "preview", plan: PlanPreview }`.',
            'Participants get `{ access: "member", plan: Plan }` with answer counts per time, the best time, votes per place and the participants. Everyone else, guests included, gets `{ access: "preview", plan: PlanPreview }`.',
          ),
          responses: {
            200: ok(L("Rencana atau pratinjaunya.", "The plan or its preview."), {
              type: "object",
              properties: {
                access: { type: "string", enum: ["member", "preview"] },
                plan: { oneOf: [ref("Plan"), ref("PlanPreview")] },
              },
            }),
            400: errorResponse(L("ID bukan UUID.", "The ID is not a UUID."), "INVALID_ID", { label: t.fields.planId }),
            404: planNotFound,
          },
        },
        put: {
          tags: planTag,
          summary: L("Ubah judul dan deskripsi", "Update title and description"),
          security: auth,
          requestBody: planBody(ref("PlanUpdateInput")),
          responses: {
            200: ok(L("Rencana setelah diubah.", "The updated plan."), ref("Plan")),
            400: validation,
            401: unauthorized,
            403: notPlanOwner,
            404: planNotFound,
          },
        },
        delete: {
          tags: planTag,
          summary: L("Hapus rencana", "Delete a plan"),
          description: L(
            "Hanya pembuatnya. Peserta, waktu, tempat, jawaban, dan suara ikut terhapus.",
            "Creator only. Participants, times, places, answers and votes are deleted with it.",
          ),
          security: auth,
          responses: {
            204: { description: L("Rencana dihapus.", "Plan deleted.") },
            401: unauthorized,
            403: notPlanOwner,
            404: planNotFound,
          },
        },
      },
      "/api/plans/{id}/participants": {
        parameters: [planParam],
        post: {
          tags: planTag,
          summary: L("Bergabung lewat tautan", "Join through the link"),
          description: L(
            "Tanpa body. Paling banyak 50 peserta. Akun yang pernah dikeluarkan mendapat 404. Rencana yang sudah ditetapkan tetap bisa diikuti untuk dibaca.",
            "No body. At most 50 participants. An account that was removed gets 404. A fixed plan can still be joined to read it.",
          ),
          security: auth,
          responses: {
            200: ok(L("Rencana lengkap.", "The full plan."), ref("Plan")),
            401: unauthorized,
            404: planNotFound,
            409: errorResponse(L("Sudah 50 peserta.", "Already 50 participants."), "PLAN_FULL"),
          },
        },
      },
      "/api/plans/{id}/participants/{userId}": {
        parameters: [planParam, uuidParam("userId", t.fields.userId)],
        delete: {
          tags: planTag,
          summary: L("Keluar, atau keluarkan peserta", "Leave, or remove a participant"),
          description: L(
            "Id sendiri: keluar. Id akun lain: hanya pembuat rencana, dan akun itu tidak bisa bergabung lagi. Jawaban dan suara peserta ikut terhapus. Pembuat rencana tidak bisa keluar.",
            "Your own id: leave. Another account's id: creator only, and that account cannot join again. The participant's answers and votes are deleted. The creator cannot leave.",
          ),
          security: auth,
          responses: {
            204: { description: L("Peserta keluar.", "The participant left.") },
            401: unauthorized,
            403: notPlanOwner,
            404: errorResponse(
              L(
                "Rencana tidak ditemukan (PLAN_NOT_FOUND), atau akun itu bukan peserta (PARTICIPANT_NOT_FOUND).",
                "Plan not found (PLAN_NOT_FOUND), or that account is not a participant (PARTICIPANT_NOT_FOUND).",
              ),
              "PARTICIPANT_NOT_FOUND",
            ),
            409: errorResponse(L("Pembuat rencana tetap peserta.", "The creator stays a participant."), "OWNER_STAYS"),
          },
        },
      },
      "/api/plans/{id}/slots": {
        parameters: [planParam],
        post: {
          tags: planTag,
          summary: L("Tambah usulan waktu", "Add a proposed time"),
          security: auth,
          requestBody: planBody(ref("SlotInput"), { startsAt: "2026-11-08T19:00", endsAt: "2026-11-08T21:00" }),
          responses: {
            201: ok(L("Rencana setelah diubah.", "The updated plan."), ref("Plan")),
            400: validation,
            401: unauthorized,
            403: notPlanOwner,
            404: planNotFound,
            409: errorResponse(
              L(
                "Sudah 12 waktu (PLAN_LIMIT_REACHED), waktu yang sama sudah ada (SLOT_EXISTS), atau rencana sudah ditetapkan (PLAN_CLOSED).",
                "Already 12 times (PLAN_LIMIT_REACHED), the same time exists (SLOT_EXISTS), or the plan is fixed (PLAN_CLOSED).",
              ),
              "PLAN_LIMIT_REACHED",
            ),
          },
        },
      },
      "/api/plans/{id}/slots/{slotId}": {
        parameters: [planParam, uuidParam("slotId", t.fields.slotId)],
        delete: {
          tags: planTag,
          summary: L("Hapus usulan waktu", "Remove a proposed time"),
          security: auth,
          responses: {
            204: { description: L("Waktu dihapus beserta jawabannya.", "Time removed with its answers.") },
            401: unauthorized,
            403: notPlanOwner,
            404: errorResponse(L("Waktu tidak ditemukan.", "Time not found."), "SLOT_NOT_FOUND"),
            409: planClosed,
          },
        },
      },
      "/api/plans/{id}/places": {
        parameters: [planParam],
        post: {
          tags: planTag,
          summary: L("Usulkan tempat", "Suggest a place"),
          description: memberOrPreview,
          security: auth,
          requestBody: planBody(ref("PlaceInput"), {
            name: L("Arena Futsal Kebayoran", "Kebayoran futsal arena"),
            detail: L("Parkir luas", "Plenty of parking"),
          }),
          responses: {
            201: ok(L("Rencana setelah diubah.", "The updated plan."), ref("Plan")),
            400: validation,
            401: unauthorized,
            403: notPlanMember,
            404: planNotFound,
            409: errorResponse(
              L(
                "Sudah 12 tempat (PLAN_LIMIT_REACHED), atau rencana sudah ditetapkan (PLAN_CLOSED).",
                "Already 12 places (PLAN_LIMIT_REACHED), or the plan is fixed (PLAN_CLOSED).",
              ),
              "PLAN_LIMIT_REACHED",
            ),
          },
        },
      },
      "/api/plans/{id}/places/{placeId}": {
        parameters: [planParam, uuidParam("placeId", t.fields.placeId)],
        delete: {
          tags: planTag,
          summary: L("Hapus usulan tempat", "Remove a suggested place"),
          description: L("Oleh pengusulnya atau pembuat rencana.", "By whoever suggested it or the plan's creator."),
          security: auth,
          responses: {
            204: { description: L("Tempat dihapus beserta suaranya.", "Place removed with its votes.") },
            401: unauthorized,
            403: notPlanOwner,
            404: errorResponse(L("Tempat tidak ditemukan.", "Place not found."), "PLACE_NOT_FOUND"),
            409: planClosed,
          },
        },
      },
      "/api/plans/{id}/availability": {
        parameters: [planParam],
        put: {
          tags: planTag,
          summary: L("Jawab waktu", "Answer times"),
          description: L(
            "Hanya jawaban akun yang sedang masuk. Waktu yang tidak disebut tidak berubah.",
            "Only the logged-in account's answers. Times not listed are unchanged.",
          ),
          security: auth,
          requestBody: planBody(
            {
              type: "object",
              required: ["answers"],
              properties: {
                answers: {
                  type: "array",
                  maxItems: 12,
                  items: {
                    type: "object",
                    required: ["slotId", "answer"],
                    properties: {
                      slotId: { type: "string", format: "uuid" },
                      answer: { type: "string", enum: ["yes", "maybe", "no"] },
                    },
                  },
                },
              },
            },
            { answers: [{ slotId: "8d1f2c3b-4a5e-4f60-8b7c-9d0e1f2a3b4c", answer: "yes" }] },
          ),
          responses: {
            200: ok(L("Rencana setelah diubah.", "The updated plan."), ref("Plan")),
            400: validation,
            401: unauthorized,
            403: notPlanMember,
            404: errorResponse(
              L(
                "Rencana tidak ditemukan, atau waktu bukan milik rencana ini (SLOT_NOT_FOUND).",
                "Plan not found, or a time does not belong to this plan (SLOT_NOT_FOUND).",
              ),
              "SLOT_NOT_FOUND",
            ),
            409: planClosed,
          },
        },
      },
      "/api/plans/{id}/votes": {
        parameters: [planParam],
        put: {
          tags: planTag,
          summary: L("Pilih tempat", "Vote for places"),
          description: L(
            "Boleh lebih dari satu tempat. Daftar ini menggantikan pilihan sebelumnya; daftar kosong menghapus semua pilihan.",
            "More than one place is allowed. The list replaces earlier votes; an empty list removes them all.",
          ),
          security: auth,
          requestBody: planBody(
            {
              type: "object",
              required: ["placeIds"],
              properties: { placeIds: { type: "array", maxItems: 12, items: { type: "string", format: "uuid" } } },
            },
            { placeIds: ["3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f"] },
          ),
          responses: {
            200: ok(L("Rencana setelah diubah.", "The updated plan."), ref("Plan")),
            400: validation,
            401: unauthorized,
            403: notPlanMember,
            404: errorResponse(
              L("Tempat bukan milik rencana ini.", "A place does not belong to this plan."),
              "PLACE_NOT_FOUND",
            ),
            409: planClosed,
          },
        },
      },
      "/api/plans/{id}/finalize": {
        parameters: [planParam],
        post: {
          tags: planTag,
          summary: L("Tetapkan waktu dan tempat", "Fix the time and place"),
          description: L(
            "Hanya pembuatnya, dengan waktu (dan tempat, boleh null) dari rencana ini sendiri. Setelah itu jawaban, suara, dan usulan dikunci.",
            "Creator only, with a time (and a place, may be null) of this plan. Answers, votes and proposals are then locked.",
          ),
          security: auth,
          requestBody: planBody(
            {
              type: "object",
              required: ["slotId"],
              properties: {
                slotId: { type: "string", format: "uuid" },
                placeId: { type: ["string", "null"], format: "uuid", default: null },
              },
            },
            { slotId: "8d1f2c3b-4a5e-4f60-8b7c-9d0e1f2a3b4c", placeId: null },
          ),
          responses: {
            200: ok(L("Rencana yang sudah ditetapkan.", "The fixed plan."), ref("Plan")),
            400: validation,
            401: unauthorized,
            403: notPlanOwner,
            404: errorResponse(
              L(
                "Waktu (SLOT_NOT_FOUND) atau tempat (PLACE_NOT_FOUND) bukan milik rencana ini.",
                "The time (SLOT_NOT_FOUND) or place (PLACE_NOT_FOUND) does not belong to this plan.",
              ),
              "SLOT_NOT_FOUND",
            ),
          },
        },
        delete: {
          tags: planTag,
          summary: L("Buka kembali rencana", "Reopen the plan"),
          security: auth,
          responses: {
            200: ok(L("Rencana terbuka lagi.", "The plan is open again."), ref("Plan")),
            401: unauthorized,
            403: notPlanOwner,
            404: planNotFound,
          },
        },
      },
      "/api/events/{id}/registrations/{registrationId}": {
        parameters: [uuidParam("id", t.fields.eventId), uuidParam("registrationId", t.fields.registrationId)],
        delete: {
          tags: [L("Pendaftaran", "Registrations")],
          summary: L("Batalkan atau hapus pendaftaran", "Cancel or remove a registration"),
          description: L(
            "Oleh peserta itu sendiri, pemilik acara, atau admin.",
            "By the attendee, the event's owner or an admin.",
          ),
          security: auth,
          responses: {
            204: { description: L("Pendaftaran dihapus.", "Registration removed.") },
            401: unauthorized,
            403: notOwner,
            404: errorResponse(L("Pendaftaran tidak ditemukan.", "Registration not found."), "REGISTRATION_NOT_FOUND"),
          },
        },
      },
      "/api/events/{id}/ics": {
        parameters: [uuidParam("id", t.fields.eventId)],
        get: {
          tags: [L("Acara", "Events")],
          summary: L("Berkas kalender acara (.ics)", "Event calendar file (.ics)"),
          description: L(
            "Berkas iCalendar satu acara untuk ditambahkan ke aplikasi kalender. Acara bersifat publik, jadi tidak perlu masuk.",
            "An iCalendar file for one event, to add to a calendar app. Events are public, so no login is needed.",
          ),
          responses: {
            200: {
              description: L("Berkas kalender.", "Calendar file."),
              content: { "text/calendar": { schema: { type: "string" } } },
            },
            404: eventNotFound,
          },
        },
      },
      "/api/plans/{id}/ics": {
        parameters: [uuidParam("id", t.fields.planId)],
        get: {
          tags: planTag,
          summary: L("Berkas kalender rencana (.ics)", "Plan calendar file (.ics)"),
          description: L(
            "Hanya untuk rencana yang sudah ditetapkan, dan hanya untuk pesertanya.",
            "Only for a plan that has been fixed, and only for its participants.",
          ),
          security: auth,
          responses: {
            200: {
              description: L("Berkas kalender.", "Calendar file."),
              content: { "text/calendar": { schema: { type: "string" } } },
            },
            401: unauthorized,
            403: notPlanMember,
            404: planNotFound,
            409: errorResponse(L("Rencana belum ditetapkan.", "The plan is not fixed yet."), "PLAN_NOT_FINAL"),
          },
        },
      },
      "/api/events/{id}/waitlist": {
        parameters: [uuidParam("id", t.fields.eventId)],
        get: {
          tags: attendanceTag,
          summary: L("Daftar tunggu acara", "Event waitlist"),
          description: L(
            "Pemilik acara dan admin melihat seluruh antrean; akun lain hanya melihat dirinya sendiri (daftar kosong bila tidak menunggu).",
            "The event's owner and admins see the whole queue; other accounts only see themselves (an empty list if not waiting).",
          ),
          security: auth,
          responses: {
            200: ok(L("Antrean, yang paling awal dulu.", "The queue, earliest first."), {
              type: "array",
              items: ref("WaitlistEntry"),
            }),
            401: unauthorized,
            404: eventNotFound,
          },
        },
      },
      "/api/events/{id}/waitlist/{entryId}": {
        parameters: [uuidParam("id", t.fields.eventId), uuidParam("entryId", t.fields.waitlistId)],
        delete: {
          tags: attendanceTag,
          summary: L("Keluar dari daftar tunggu", "Leave the waitlist"),
          description: L(
            "Oleh orang itu sendiri, pemilik acara, atau admin.",
            "By the person themselves, the event's owner or an admin.",
          ),
          security: auth,
          responses: {
            204: { description: L("Dikeluarkan dari antrean.", "Removed from the queue.") },
            401: unauthorized,
            403: notOwner,
            404: errorResponse(L("Data antrean tidak ditemukan.", "Waitlist entry not found."), "WAITLIST_NOT_FOUND"),
          },
        },
      },
      "/api/events/{id}/ticket": {
        parameters: [uuidParam("id", t.fields.eventId)],
        get: {
          tags: attendanceTag,
          summary: L("Tiket saya di acara ini", "My ticket for this event"),
          description: L(
            "Kode tiket acak yang tidak bisa ditebak, tautan check-in yang menjadi isi kode QR, dan waktu hadir bila sudah dicatat. Hanya milik akun sendiri.",
            "An unguessable random ticket code, the check-in URL that goes into the QR code, and the check-in time once recorded. Only the account's own.",
          ),
          security: auth,
          responses: {
            200: ok(L("Tiket.", "Ticket."), ref("Ticket")),
            401: unauthorized,
            404: errorResponse(
              L(
                "Acara tidak ditemukan, atau akun ini tidak terdaftar di acara itu.",
                "Event not found, or this account is not registered for it.",
              ),
              "REGISTRATION_NOT_FOUND",
            ),
          },
        },
      },
      "/api/events/{id}/attendance": {
        parameters: [uuidParam("id", t.fields.eventId)],
        get: {
          tags: attendanceTag,
          summary: L("Daftar hadir", "Attendance list"),
          description: L(
            "Pendaftar dengan status hadirnya, jumlah yang hadir, dan persentasenya. Pemilik acara dan admin saja.",
            "Registrations with their check-in status, the number present and the rate. The event's owner and admins only.",
          ),
          security: auth,
          responses: {
            200: ok(L("Daftar hadir.", "Attendance."), ref("Attendance")),
            401: unauthorized,
            403: notOwner,
            404: eventNotFound,
          },
        },
        head: {
          tags: attendanceTag,
          summary: L("Cek hak kelola kehadiran", "Check attendance access"),
          description: L(
            "Hanya memeriksa apakah akun ini boleh mengelola kehadiran acara, tanpa membaca daftar hadir.",
            "Only checks whether this account may manage the event's attendance, without reading the list.",
          ),
          security: auth,
          responses: {
            204: { description: L("Boleh.", "Allowed.") },
            401: unauthorized,
            403: notOwner,
            404: eventNotFound,
          },
        },
      },
      "/api/events/{id}/checkin": {
        parameters: [uuidParam("id", t.fields.eventId)],
        post: {
          tags: attendanceTag,
          summary: L("Catat kehadiran", "Check someone in"),
          description: L(
            "Isi salah satu: `registrationId` (mengetuk nama) atau `ticket` (isi QR). Pemilik acara dan admin saja. Mencatat dua kali tidak mengubah waktu hadir pertama (`alreadyCheckedIn` true).",
            "Provide one of `registrationId` (tapping a name) or `ticket` (the QR content). The event's owner and admins only. Checking in twice keeps the first time (`alreadyCheckedIn` true).",
          ),
          security: auth,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    registrationId: { type: "string", format: "uuid" },
                    ticket: { type: "string", pattern: "^[0-9a-f]{32}$" },
                  },
                },
                example: { registrationId: "3f2b8c1e-6a4d-4e0b-9c7a-2d5e8f1a0b3c" },
              },
            },
          },
          responses: {
            200: ok(L("Tercatat hadir.", "Checked in."), ref("CheckedIn")),
            400: validation,
            401: unauthorized,
            403: notOwner,
            404: errorResponse(
              L(
                "Acara, pendaftaran (REGISTRATION_NOT_FOUND), atau tiket (TICKET_NOT_FOUND) tidak ditemukan.",
                "Event, registration (REGISTRATION_NOT_FOUND) or ticket (TICKET_NOT_FOUND) not found.",
              ),
              "TICKET_NOT_FOUND",
            ),
          },
        },
      },
      "/api/events/{id}/checkin/{registrationId}": {
        parameters: [uuidParam("id", t.fields.eventId), uuidParam("registrationId", t.fields.registrationId)],
        delete: {
          tags: attendanceTag,
          summary: L("Batalkan catatan hadir", "Undo a check-in"),
          security: auth,
          responses: {
            200: ok(L("Catatan hadir dicabut.", "Check-in removed."), ref("AttendanceRow")),
            401: unauthorized,
            403: notOwner,
            404: errorResponse(L("Pendaftaran tidak ditemukan.", "Registration not found."), "REGISTRATION_NOT_FOUND"),
          },
        },
      },
      "/api/ai/draft": {
        post: {
          tags: [L("Cari dan Tanya", "Search and ask")],
          summary: L("Tulis draf deskripsi dengan AI", "Write a description draft with AI"),
          description: L(
            "Menyusun dua sampai empat kalimat deskripsi acara atau rencana dari judul dan poin singkat (opsional). Judul dan poin dikirim ke penyedia AI. Memakai satu kuota harian yang sama dengan Tanya; kuota dikembalikan bila tidak ada draf yang bisa dipakai. Batas waktu 45 detik.",
            "Writes two to four sentences of description for an event or plan from the title and optional rough points. The title and points are sent to an AI provider. Uses one of the same daily quota as Ask; the quota is returned if no usable draft came back. 45 second timeout.",
          ),
          security: auth,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["kind", "title"],
                  properties: {
                    kind: { type: "string", enum: ["event", "plan"] },
                    title: { type: "string", minLength: 3, maxLength: 120 },
                    points: { type: "string", maxLength: 1000, default: "" },
                  },
                },
                example: {
                  kind: "event",
                  title: L("Futsal Sabtu sore", "Saturday afternoon futsal"),
                  points: L("bawa sepatu, patungan lapangan", "bring shoes, split the pitch fee"),
                },
              },
            },
          },
          responses: {
            200: ok(L("Draf.", "Draft."), {
              type: "object",
              properties: { description: { type: "string", maxLength: 1200 } },
            }),
            400: validation,
            401: unauthorized,
            422: errorResponse(L("Teks ditolak model.", "The text was refused by the model."), "AI_REFUSED"),
            429: errorResponse(
              L("Kuota harian habis (atau AI_BUSY: kuota total).", "Daily quota used up (or AI_BUSY: total quota)."),
              "AI_QUOTA_EXCEEDED",
            ),
            502: errorResponse(
              L("Model gagal atau tidak memberi draf yang bisa dipakai.", "The model failed or gave no usable draft."),
              "AI_DRAFT_FAILED",
            ),
            503: errorResponse(L("Fitur AI sedang tidak aktif.", "The AI feature is off."), "AI_UNAVAILABLE"),
          },
        },
      },
    },
    components: {
      securitySchemes: {
        session: {
          type: "apiKey",
          in: "cookie",
          name: "kumpul_session",
          description: L(
            "Cookie sesi dari POST /api/session atau POST /api/users.",
            "Session cookie from POST /api/session or POST /api/users.",
          ),
        },
      },
      schemas: {
        NoteInput: {
          type: "object",
          required: ["title"],
          properties: {
            title: { type: "string", minLength: 1, maxLength: 120 },
            body: { type: "string", maxLength: 4000, default: "" },
            eventId: {
              type: ["string", "null"],
              format: "uuid",
              description: L("Acara terkait (opsional).", "Related event (optional)."),
            },
            planId: {
              type: ["string", "null"],
              format: "uuid",
              description: L(
                "Rencana terkait (opsional, hanya rencana yang Anda ikuti). Tidak dikirim = tautan lama dibiarkan. Tidak boleh bersama eventId.",
                "Related plan (optional, only plans you take part in). Omitted = the existing link is kept. Not together with eventId.",
              ),
            },
          },
        },
        Note: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            title: { type: "string" },
            body: { type: "string" },
            eventId: { type: ["string", "null"], format: "uuid" },
            eventTitle: { type: ["string", "null"] },
            planId: { type: ["string", "null"], format: "uuid" },
            planTitle: { type: ["string", "null"] },
            createdAt: { type: "string", format: "date-time" },
            updatedAt: { type: "string", format: "date-time" },
          },
        },
        SearchResult: {
          type: "object",
          properties: {
            mode: { type: "string", enum: ["keyword", "semantic", "hybrid"] },
            hits: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  kind: { type: "string", enum: ["event", "note", "plan"] },
                  id: { type: "string", format: "uuid" },
                  title: { type: "string" },
                  snippet: {
                    type: "string",
                    description: L(
                      "Teks biasa; kata yang cocok diapit U+E000 dan U+E001.",
                      "Plain text; matched words are wrapped in U+E000 and U+E001.",
                    ),
                  },
                  score: { type: "number" },
                  similarity: { type: ["number", "null"] },
                  matchedBy: { type: "array", items: { type: "string", enum: ["keyword", "semantic"] } },
                  startsAt: { type: ["string", "null"], format: "date-time" },
                  endsAt: { type: ["string", "null"], format: "date-time" },
                  location: { type: ["string", "null"] },
                },
              },
            },
          },
        },
        SlotInput: {
          type: "object",
          required: ["startsAt", "endsAt"],
          properties: {
            startsAt: {
              type: "string",
              description: L(
                "`YYYY-MM-DDTHH:mm` (WIB) atau ISO 8601 dengan zona waktu.",
                "`YYYY-MM-DDTHH:mm` (WIB) or ISO 8601 with a time zone.",
              ),
            },
            endsAt: { type: "string", description: L("Harus setelah startsAt.", "Must be after startsAt.") },
          },
        },
        PlaceInput: {
          type: "object",
          required: ["name"],
          properties: {
            name: { type: "string", minLength: 2, maxLength: 120 },
            detail: { type: "string", maxLength: 240, default: "" },
          },
        },
        PlanInput: {
          type: "object",
          required: ["title", "slots"],
          properties: {
            title: { type: "string", minLength: 3, maxLength: 120 },
            description: { type: "string", maxLength: 2000, default: "" },
            slots: { type: "array", minItems: 1, maxItems: 12, items: ref("SlotInput") },
            places: { type: "array", maxItems: 12, default: [], items: ref("PlaceInput") },
          },
        },
        PlanUpdateInput: {
          type: "object",
          required: ["title"],
          properties: {
            title: { type: "string", minLength: 3, maxLength: 120 },
            description: { type: "string", maxLength: 2000, default: "" },
          },
        },
        Plan: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            ownerId: { type: "string", format: "uuid" },
            ownerName: { type: "string" },
            title: { type: "string" },
            description: { type: "string" },
            status: { type: "string", enum: ["open", "final"] },
            finalSlotId: { type: ["string", "null"], format: "uuid" },
            finalPlaceId: { type: ["string", "null"], format: "uuid" },
            eventId: { type: ["string", "null"], format: "uuid" },
            isOwner: { type: "boolean" },
            bestSlotId: {
              type: ["string", "null"],
              format: "uuid",
              description: L(
                '"Bisa" terbanyak, lalu "mungkin" terbanyak, lalu paling awal; null bila belum ada yang menjawab bisa atau mungkin.',
                'Most "yes", then most "maybe", then earliest; null when nobody answered yes or maybe yet.',
              ),
            },
            slots: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id: { type: "string", format: "uuid" },
                  startsAt: { type: "string", format: "date-time" },
                  endsAt: { type: "string", format: "date-time" },
                  yes: { type: "integer" },
                  maybe: { type: "integer" },
                  no: { type: "integer" },
                  myAnswer: { type: ["string", "null"], enum: ["yes", "maybe", "no", null] },
                  answers: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        userId: { type: "string", format: "uuid" },
                        answer: { type: "string", enum: ["yes", "maybe", "no"] },
                      },
                    },
                  },
                },
              },
            },
            places: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id: { type: "string", format: "uuid" },
                  name: { type: "string" },
                  detail: { type: "string" },
                  createdBy: { type: ["string", "null"], format: "uuid" },
                  createdByName: { type: ["string", "null"] },
                  votes: { type: "integer" },
                  voters: { type: "array", items: { type: "string", format: "uuid" } },
                  myVote: { type: "boolean" },
                  canRemove: { type: "boolean" },
                },
              },
            },
            participants: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  userId: { type: "string", format: "uuid" },
                  name: { type: "string" },
                  joinedAt: { type: "string", format: "date-time" },
                  isOwner: { type: "boolean" },
                },
              },
            },
            createdAt: { type: "string", format: "date-time" },
            updatedAt: { type: "string", format: "date-time" },
          },
        },
        PlanPreview: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            title: { type: "string" },
            ownerName: { type: "string" },
            status: { type: "string", enum: ["open", "final"] },
            participantCount: { type: "integer" },
            slotCount: { type: "integer" },
            placeCount: { type: "integer" },
            isMember: { type: "boolean" },
            canJoin: {
              type: "boolean",
              description: L(
                "Akun ini boleh bergabung (masuk, belum peserta, tidak pernah dikeluarkan, belum 50 peserta).",
                "This account may join (logged in, not yet a participant, never removed, under 50 participants).",
              ),
            },
          },
        },
        PlanSummary: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            title: { type: "string" },
            status: { type: "string", enum: ["open", "final"] },
            ownerId: { type: "string", format: "uuid" },
            ownerName: { type: "string" },
            isOwner: { type: "boolean" },
            participantCount: { type: "integer" },
            slotCount: { type: "integer" },
            placeCount: { type: "integer" },
            unansweredCount: { type: "integer" },
            finalStartsAt: { type: ["string", "null"], format: "date-time" },
            finalEndsAt: { type: ["string", "null"], format: "date-time" },
            finalPlaceName: { type: ["string", "null"] },
            updatedAt: { type: "string", format: "date-time" },
          },
        },
        RegisterInput: {
          type: "object",
          required: ["name", "email", "password"],
          properties: {
            name: { type: "string", minLength: 2, maxLength: 80, description: t.fields.name },
            email: {
              type: "string",
              format: "email",
              maxLength: 160,
              description: L("Satu email untuk satu akun.", "One email per account."),
            },
            password: {
              type: "string",
              minLength: 8,
              maxLength: 200,
              description: L("Disimpan sebagai hash scrypt.", "Stored as a scrypt hash."),
            },
          },
        },
        LoginInput: {
          type: "object",
          required: ["email", "password"],
          properties: { email: { type: "string", format: "email" }, password: { type: "string" } },
        },
        User: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            name: { type: "string" },
            email: { type: "string", format: "email" },
            isAdmin: {
              type: "boolean",
              description: L("Admin dapat mengelola acara siapa pun.", "Admins can manage any event."),
            },
            createdAt: { type: "string", format: "date-time" },
          },
        },
        EventInput: {
          type: "object",
          required: ["title", "host", "location", "startsAt", "endsAt"],
          properties: {
            title: { type: "string", minLength: 3, maxLength: 120, description: t.fields.title },
            host: {
              type: "string",
              minLength: 2,
              maxLength: 80,
              description: L("Nama penyelenggara yang ditampilkan.", "Organiser name shown on the event."),
            },
            description: { type: "string", maxLength: 2000, default: "", description: t.fields.description },
            location: { type: "string", minLength: 2, maxLength: 160, description: t.fields.location },
            startsAt: {
              type: "string",
              description: L(
                "`YYYY-MM-DDTHH:mm` (WIB) atau ISO 8601 dengan zona waktu.",
                "`YYYY-MM-DDTHH:mm` (WIB) or ISO 8601 with a time zone.",
              ),
            },
            endsAt: { type: "string", description: L("Harus setelah startsAt.", "Must be after startsAt.") },
            capacity: {
              type: ["integer", "null"],
              minimum: 1,
              maximum: 10000,
              default: null,
              description: L("null = tidak dibatasi.", "null = unlimited."),
            },
          },
        },
        Event: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            ownerId: { type: "string", format: "uuid", description: L("Akun pemilik acara.", "The owning account.") },
            title: { type: "string" },
            host: { type: "string" },
            description: { type: "string" },
            location: { type: "string" },
            startsAt: { type: "string", format: "date-time" },
            endsAt: { type: "string", format: "date-time" },
            capacity: { type: ["integer", "null"] },
            registeredCount: { type: "integer" },
            firstAttendees: {
              type: "array",
              items: { type: "string" },
              description: L("Nama tiga peserta pertama.", "Names of the first three attendees."),
            },
            createdAt: { type: "string", format: "date-time" },
            updatedAt: { type: "string", format: "date-time" },
          },
        },
        WaitlistEntry: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            eventId: { type: "string", format: "uuid" },
            userId: { type: "string", format: "uuid" },
            name: { type: "string" },
            email: { type: "string" },
            position: { type: "integer", minimum: 1 },
            createdAt: { type: "string", format: "date-time" },
          },
        },
        RegistrationResult: {
          type: "object",
          description: L(
            "Pendaftaran (status registered), atau data antrean (status waitlisted, dengan position).",
            "A registration (status registered), or a waitlist entry (status waitlisted, with position).",
          ),
          properties: {
            id: { type: "string", format: "uuid" },
            eventId: { type: "string", format: "uuid" },
            userId: { type: "string", format: "uuid" },
            name: { type: "string" },
            email: { type: "string" },
            createdAt: { type: "string", format: "date-time" },
            status: { type: "string", enum: ["registered", "waitlisted"] },
            position: { type: "integer", minimum: 1 },
          },
        },
        Ticket: {
          type: "object",
          properties: {
            ticket: { type: "string", pattern: "^[0-9a-f]{32}$" },
            checkInUrl: { type: "string", format: "uri" },
            checkedInAt: { type: ["string", "null"], format: "date-time" },
          },
        },
        AttendanceRow: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid", description: L("ID pendaftaran.", "Registration ID.") },
            eventId: { type: "string", format: "uuid" },
            userId: { type: "string", format: "uuid" },
            name: { type: "string" },
            email: { type: "string" },
            createdAt: { type: "string", format: "date-time" },
            checkedInAt: { type: ["string", "null"], format: "date-time" },
          },
        },
        CheckedIn: {
          allOf: [ref("AttendanceRow"), { type: "object", properties: { alreadyCheckedIn: { type: "boolean" } } }],
        },
        Attendance: {
          type: "object",
          properties: {
            total: { type: "integer" },
            checkedIn: { type: "integer" },
            rate: { type: "number", description: L("Persen yang hadir.", "Percent present.") },
            attendees: { type: "array", items: ref("AttendanceRow") },
          },
        },
        Registration: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            eventId: { type: "string", format: "uuid" },
            userId: { type: "string", format: "uuid" },
            name: { type: "string" },
            email: {
              type: "string",
              description: L(
                "Disamarkan kecuali untuk pemilik acara dan admin.",
                "Masked except for the event's owner and admins.",
              ),
            },
            createdAt: { type: "string", format: "date-time" },
          },
        },
        Health: {
          type: "object",
          properties: {
            status: { type: "string", enum: ["ok", "error"] },
            web: { type: "string", enum: ["up"] },
            database: { type: "string", enum: ["up", "down"] },
            databaseLatencyMs: { type: "number" },
            environment: { type: "string" },
            uptimeSeconds: { type: "integer" },
            time: { type: "string", format: "date-time" },
          },
        },
        Error: {
          type: "object",
          required: ["error"],
          properties: {
            error: {
              type: "object",
              required: ["code", "message"],
              properties: {
                code: { type: "string" },
                message: { type: "string" },
                fields: { type: "object", additionalProperties: { type: "string" } },
              },
            },
          },
        },
      },
    },
  };
}
