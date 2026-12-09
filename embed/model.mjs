import { env, pipeline } from "@huggingface/transformers";

// Satu-satunya tempat konfigurasi model embedding dan parameter inferensi.
export const MODEL = process.env.EMBED_MODEL ?? "onnx-community/granite-embedding-97m-multilingual-r2-ONNX";
export const REVISION = process.env.EMBED_REVISION ?? "536a9f241cb3f02a9c5995a1e708c784bd274859";
export const DTYPE = process.env.EMBED_DTYPE ?? "fp32";
export const POOLING = process.env.EMBED_POOLING ?? "cls";
export const QUERY_PREFIX = process.env.EMBED_QUERY_PREFIX ?? "";
export const PASSAGE_PREFIX = process.env.EMBED_PASSAGE_PREFIX ?? "";
export const DIMENSIONS = 384;
export const MODEL_NAME = `${MODEL}@${REVISION.slice(0, 12)}:${DTYPE}`;

const parsedThreads = Number.parseInt(process.env.EMBED_THREADS ?? "2", 10);
export const THREADS = Number.isInteger(parsedThreads) && parsedThreads > 0 ? parsedThreads : 2;

// Model dibundel ke /models saat build image; saat runtime layanan berjalan sepenuhnya luring.
env.cacheDir = env.localModelPath = "/models";
env.allowRemoteModels = process.env.ALLOW_DOWNLOAD === "1";

let extractor;
let loadingPromise;

export async function loadModel() {
  if (extractor) {
    return extractor;
  }
  if (!loadingPromise) {
    loadingPromise = pipeline("feature-extraction", MODEL, {
      dtype: DTYPE,
      device: "cpu",
      revision: REVISION,
      session_options: { intraOpNumThreads: THREADS },
    })
      .then((pipe) => {
        extractor = pipe;
        return pipe;
      })
      .catch((error) => {
        loadingPromise = undefined;
        throw error;
      });
  }
  return loadingPromise;
}

// Menghasilkan vektor 384 dimensi yang ternormalisasi untuk daftar teks bertipe query atau passage.
export async function embed(texts, kind) {
  if (kind !== "query" && kind !== "passage") {
    throw new Error("Jenis embedding harus 'query' atau 'passage'");
  }
  if (!Array.isArray(texts) || texts.length === 0) {
    throw new Error("Daftar teks tidak boleh kosong");
  }

  const pipe = await loadModel();
  const prefix = kind === "query" ? QUERY_PREFIX : PASSAGE_PREFIX;
  const prefixed = prefix ? texts.map((text) => `${prefix}${text}`) : texts;

  const output = await pipe(prefixed, { pooling: POOLING, normalize: true });
  const raw = output.tolist();
  const vectors = Array.isArray(raw[0]) ? raw : [raw];

  if (vectors.length !== texts.length) {
    throw new Error(`Jumlah vektor (${vectors.length}) tidak sesuai dengan jumlah teks (${texts.length})`);
  }

  for (let i = 0; i < vectors.length; i += 1) {
    const vector = vectors[i];
    if (!Array.isArray(vector) || vector.length !== DIMENSIONS) {
      throw new Error(`Dimensi vektor ke-${i} tidak valid`);
    }
    for (let j = 0; j < DIMENSIONS; j += 1) {
      if (typeof vector[j] !== "number" || !Number.isFinite(vector[j])) {
        throw new Error(`Nilai vektor ke-${i} pada indeks ${j} tidak berhingga`);
      }
    }
  }

  return vectors;
}
