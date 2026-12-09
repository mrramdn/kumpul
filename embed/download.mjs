import { DIMENSIONS, MODEL_NAME, embed, loadModel } from "./model.mjs";

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 5000;

function log(level, msg, fields = {}) {
  console.log(JSON.stringify({ time: new Date().toISOString(), level, msg, ...fields }));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Memuat model saat build image dan memverifikasi hasil inferensi awal.
async function warmup() {
  let lastError;
  for (let attempt = 1; attempt <= MAX_RETRIES + 1; attempt += 1) {
    try {
      await loadModel();
      lastError = undefined;
      break;
    } catch (error) {
      lastError = error;
      log("warn", "gagal memuat model saat unduh awal", {
        attempt,
        maxAttempts: MAX_RETRIES + 1,
        error: error instanceof Error ? error.message : String(error),
      });
      if (attempt <= MAX_RETRIES) {
        await sleep(RETRY_DELAY_MS);
      }
    }
  }

  if (lastError) {
    throw lastError;
  }

  const vectors = await embed(["uji"], "query");
  if (vectors.length !== 1 || vectors[0].length !== DIMENSIONS) {
    throw new Error(`Dimensi vektor uji tidak sesuai: ${vectors[0]?.length ?? 0}`);
  }

  log("info", "model berhasil diunduh dan diverifikasi", {
    model: MODEL_NAME,
    dimensions: vectors[0].length,
  });
}

try {
  await warmup();
} catch (error) {
  log("error", "unduh awal model gagal", {
    model: MODEL_NAME,
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
}
