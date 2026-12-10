// Alamat situs seperti yang dilihat pengunjung (di belakang nginx: dari header X-Forwarded-*), untuk tautan
// absolut di berkas kalender dan kode QR. Nilai header dibersihkan: hanya karakter nama host yang diterima.

const HOST = /^[a-z0-9.-]+(:\d{1,5})?$/i;

export function originOf(headers: Headers) {
  const forwarded = headers.get("x-forwarded-host")?.split(",")[0].trim();
  const direct = headers.get("host")?.trim();
  const host = [forwarded, direct].find((value) => value && HOST.test(value)) ?? "localhost";
  const proto = headers.get("x-forwarded-proto")?.split(",")[0].trim();
  const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
  return `${proto === "http" || proto === "https" ? proto : local ? "http" : "https"}://${host}`;
}
