// Berkas kalender (iCalendar, RFC 5545) untuk satu kegiatan: acara atau rencana yang sudah ditetapkan.
// Ditulis tangan karena hanya satu VEVENT. Waktu ditulis dalam UTC, jadi aplikasi kalender menampilkannya
// di zona waktu pemakai; baris dilipat di 75 byte dan diakhiri CRLF seperti yang disyaratkan standar.

export type IcsEntry = {
  uid: string;
  title: string;
  description?: string;
  location?: string;
  startsAt: Date;
  endsAt: Date;
  url?: string;
};

function stamp(date: Date) {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

/**
 * Meloloskan teks untuk nilai TEXT (RFC 5545 3.3.11). Semua jenis akhir baris (CRLF, LF, CR saja) menjadi
 * `\n`, dan karakter kendali lain dibuang, supaya isi kiriman pemakai tidak bisa membuka baris properti baru.
 */
export function escapeText(value: string) {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
}

/** Melipat satu baris menjadi potongan paling banyak 75 byte UTF-8 (lanjutan diawali satu spasi). */
export function foldLine(line: string) {
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    const limit = parts.length === 0 ? 75 : 74;
    if (bytes + size > limit) {
      parts.push(current);
      current = "";
      bytes = 0;
    }
    current += char;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

export function buildIcs(entry: IcsEntry, now = new Date()) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Kumpul//Kalender//ID",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${entry.uid}@kumpul`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(entry.startsAt)}`,
    `DTEND:${stamp(entry.endsAt)}`,
    `SUMMARY:${escapeText(entry.title)}`,
  ];
  if (entry.location) lines.push(`LOCATION:${escapeText(entry.location)}`);
  if (entry.description) lines.push(`DESCRIPTION:${escapeText(entry.description)}`);
  if (entry.url) lines.push(`URL:${entry.url}`);
  lines.push("STATUS:CONFIRMED", "END:VEVENT", "END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

/** Nama berkas yang aman: huruf kecil, angka, dan tanda hubung. */
export function icsFileName(title: string) {
  const slug = title
    .normalize("NFKD")
    .replace(/[^\x00-\x7f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "kumpul"}.ics`;
}

export function icsResponse(body: string, title: string, headers: Record<string, string> = {}) {
  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${icsFileName(title)}"`,
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}
