import qrcode from "qrcode-generator";

/**
 * Kode QR sebagai SVG, dibuat di server (qrcode-generator, JavaScript murni): tidak ada skrip tambahan di
 * browser dan tidak ada gambar yang diunduh. Warna hitam di atas putih dengan batas kosong 4 modul sengaja
 * tetap, tidak mengikuti tema: pemindai butuh kontras penuh, juga di mode gelap.
 */
export function TicketQr({ value, label }: { value: string; label: string }) {
  const qr = qrcode(0, "M");
  qr.addData(value);
  qr.make();
  const count = qr.getModuleCount();
  const quiet = 4;
  // Satu path untuk semua modul gelap; modul gelap berurutan di satu baris digabung jadi satu garis.
  let path = "";
  for (let row = 0; row < count; row++) {
    let col = 0;
    while (col < count) {
      if (!qr.isDark(row, col)) {
        col++;
        continue;
      }
      const start = col;
      while (col < count && qr.isDark(row, col)) col++;
      path += `M${start + quiet} ${row + quiet}h${col - start}v1h-${col - start}z`;
    }
  }
  const size = count + quiet * 2;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="size-full"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
