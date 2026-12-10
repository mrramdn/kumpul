import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/cookies";

// Halaman yang butuh akun. Yang belum masuk diarahkan ke /masuk lebih dulu.
// Ini hanya untuk kenyamanan: halaman dan API tetap memeriksa sesi di database sendiri.

// Halaman kehadiran (daftar hadir dan konfirmasi dari QR) hanya untuk pemilik acara dan admin. Halamannya
// sendiri memeriksa itu dan menampilkan "tidak ditemukan", tetapi halaman yang dialirkan selalu berstatus 200.
// Supaya akun lain benar-benar mendapat 404, proxy bertanya ke API (yang memeriksa pemiliknya) lebih dulu.
// Pemeriksaannya memakai HEAD, yang hanya mengecek hak tanpa membaca daftar hadir. Id yang bukan UUID
// langsung dianggap tidak ditemukan, jadi tidak pernah masuk ke alamat permintaan.
const ATTENDANCE_PAGE = /^\/acara\/([^/]+)\/hadir(\/|$)/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function mayManage(request: NextRequest, eventId: string) {
  if (!UUID.test(eventId)) return false;
  try {
    const response = await fetch(`http://127.0.0.1:${process.env.PORT ?? 3000}/api/events/${eventId}/attendance`, {
      method: "HEAD",
      headers: { cookie: request.headers.get("cookie") ?? "" },
      cache: "no-store",
    });
    // 401 (sesi tidak berlaku) dan kesalahan server diserahkan ke halamannya; hanya penolakan pasti jadi 404.
    return response.status !== 400 && response.status !== 403 && response.status !== 404;
  } catch {
    return true;
  }
}

export async function proxy(request: NextRequest) {
  if (!request.cookies.has(SESSION_COOKIE)) {
    const login = new URL("/masuk", request.url);
    login.searchParams.set("lanjut", request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(login);
  }
  const attendance = ATTENDANCE_PAGE.exec(request.nextUrl.pathname);
  if (attendance && !(await mayManage(request, attendance[1]))) {
    // Alamat yang tidak cocok dengan halaman mana pun: Next menjawabnya dengan halaman 404 dan status 404.
    return NextResponse.rewrite(new URL("/tidak-ditemukan", request.url));
  }
  return NextResponse.next();
}

export const config = {
  // /rencana/:id sengaja tidak ada: tautan rencana menampilkan pratinjau kepada tamu.
  matcher: [
    "/acara/baru",
    "/acara/:id/ubah",
    "/acara/:id/hadir",
    "/acara/:id/hadir/:kode",
    "/saya",
    "/catatan",
    "/tanya",
    "/rencana",
    "/rencana/baru",
    "/rencana/:id/ubah",
  ],
};
