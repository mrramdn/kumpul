// Dijalankan sekali saat proses server Next.js dimulai untuk menyiapkan metrik Prometheus.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./instrumentation-node");
  }
}
