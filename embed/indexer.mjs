import { Pool } from "pg";
import { MODEL_NAME } from "./model.mjs";

const MAX_TEXT_CHARS = 2000;
const EMPTY_SLEEP_MS = 3000;
const ERROR_RETRY_MS = 5000;
const BACKLOG_INTERVAL_MS = 5000;
const DB_ERROR_LOG_INTERVAL_MS = 60_000;
const MAX_ROW_FAILURES = 3;

const SELECT_BATCH_SQL = `
  SELECT id, title, body, content_hash FROM search_documents
  WHERE (embedding IS NULL OR embedding_model IS DISTINCT FROM $1)
    AND NOT (id::text || ':' || content_hash = ANY ($2::text[]))
  ORDER BY updated_at LIMIT 16
`;

const UPDATE_EMBEDDING_SQL = `
  UPDATE search_documents SET embedding = $3::vector, embedding_model = $4, embedded_at = now()
  WHERE id = $1 AND content_hash = $2
`;

const COUNT_BACKLOG_SQL = `
  SELECT count(*)::int AS n FROM search_documents
  WHERE embedding IS NULL OR embedding_model IS DISTINCT FROM $1
`;

function isConnectionError(error) {
  if (!error || typeof error !== "object") {
    return false;
  }
  const code = typeof error.code === "string" ? error.code : "";
  if (
    code.startsWith("08") ||
    code.startsWith("53") ||
    code.startsWith("57") ||
    code === "ECONNREFUSED" ||
    code === "ECONNRESET" ||
    code === "ETIMEDOUT" ||
    code === "EHOSTUNREACH" ||
    code === "ENOTFOUND" ||
    code === "EPIPE"
  ) {
    return true;
  }
  const message = typeof error.message === "string" ? error.message : "";
  return message.includes("Connection terminated") || message.includes("timeout expired");
}

// Menjalankan loop latar belakang untuk mengisi kolom search_documents.embedding di PostgreSQL.
export function startIndexer({ embedPassage, metrics, log }) {
  if (!process.env.DB_PASSWORD) {
    log("info", "DB_PASSWORD tidak diatur; indexer latar belakang tidak dijalankan");
    return {
      async stop() {},
      backlog() {
        return null;
      },
    };
  }

  const parsedPort = Number.parseInt(process.env.DB_PORT ?? "5432", 10);
  const pool = new Pool({
    host: process.env.DB_HOST ?? "db",
    port: Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 5432,
    database: process.env.DB_NAME ?? "kumpul",
    user: process.env.DB_USER ?? "kumpul_worker",
    password: process.env.DB_PASSWORD,
    max: 2,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 10_000,
    application_name: "kumpul-embed",
  });

  let lastDbErrorLogAt = 0;

  function logDbError(error) {
    const now = Date.now();
    if (now - lastDbErrorLogAt >= DB_ERROR_LOG_INTERVAL_MS) {
      lastDbErrorLogAt = now;
      log("error", "kesalahan database pada indexer", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  // Koneksi idle yang terputus memicu event ini; tanpa listener proses Node akan berhenti.
  pool.on("error", (error) => {
    logDbError(error);
  });

  const skipMap = new Map();
  const failureCounts = new Map();
  let lastBacklog = null;
  let lastBacklogAt = 0;
  let stopping = false;
  let sleepTimer = null;
  let wakeSleep = null;

  function sleep(ms) {
    if (stopping) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      wakeSleep = () => {
        if (sleepTimer) {
          clearTimeout(sleepTimer);
          sleepTimer = null;
        }
        wakeSleep = null;
        resolve();
      };
      sleepTimer = setTimeout(() => {
        sleepTimer = null;
        wakeSleep = null;
        resolve();
      }, ms);
    });
  }

  async function refreshBacklog() {
    const now = Date.now();
    if (now - lastBacklogAt < BACKLOG_INTERVAL_MS) {
      return;
    }
    const result = await pool.query(COUNT_BACKLOG_SQL, [MODEL_NAME]);
    const count = Number(result.rows[0]?.n ?? 0);
    lastBacklog = count;
    lastBacklogAt = now;
    metrics.indexBacklog.set(count);
  }

  async function runLoop() {
    log("info", "indexer latar belakang mulai berjalan", { model: MODEL_NAME });

    while (!stopping) {
      try {
        await refreshBacklog();
        if (stopping) {
          break;
        }

        const skipped = [...skipMap].map(([id, hash]) => `${id}:${hash}`);
        const batch = await pool.query(SELECT_BATCH_SQL, [MODEL_NAME, skipped]);
        let processedInBatch = 0;

        for (const row of batch.rows) {
          if (stopping) {
            break;
          }

          if (skipMap.has(row.id)) {
            if (skipMap.get(row.id) === row.content_hash) {
              continue;
            }
            // Hash berubah berarti dokumen diperbarui; hapus dari daftar lewati.
            skipMap.delete(row.id);
            failureCounts.delete(row.id);
          }

          const text = `${row.title ?? ""}\n${row.body ?? ""}`.slice(0, MAX_TEXT_CHARS);
          processedInBatch += 1;

          try {
            const vector = await embedPassage(text);
            const updated = await pool.query(UPDATE_EMBEDDING_SQL, [
              row.id,
              row.content_hash,
              JSON.stringify(vector),
              MODEL_NAME,
            ]);
            failureCounts.delete(row.id);
            if (updated.rowCount > 0) {
              metrics.indexedTotal.inc();
            }
          } catch (error) {
            if (stopping || error?.code === "SHUTTING_DOWN") {
              break;
            }
            if (isConnectionError(error)) {
              throw error;
            }

            const prev = failureCounts.get(row.id);
            const count = prev && prev.hash === row.content_hash ? prev.count + 1 : 1;
            if (count >= MAX_ROW_FAILURES) {
              skipMap.set(row.id, row.content_hash);
              failureCounts.delete(row.id);
              metrics.indexFailuresTotal.inc();
              log("error", "dokumen dilewati setelah gagal indeks berulang", {
                id: row.id,
                failures: count,
                error: error instanceof Error ? error.message : String(error),
              });
            } else {
              failureCounts.set(row.id, { hash: row.content_hash, count });
              log("warn", "gagal mengindeks dokumen", {
                id: row.id,
                attempt: count,
                error: error instanceof Error ? error.message : String(error),
              });
            }
          }
        }

        if (stopping) {
          break;
        }

        await refreshBacklog();

        if (batch.rows.length === 0 || processedInBatch === 0) {
          await sleep(EMPTY_SLEEP_MS);
        }
      } catch (error) {
        if (stopping) {
          break;
        }
        logDbError(error);
        await sleep(ERROR_RETRY_MS);
      }
    }
  }

  const loopPromise = runLoop();

  return {
    async stop() {
      stopping = true;
      if (wakeSleep) {
        wakeSleep();
      }
      await loopPromise;
      await pool.end();
      log("info", "indexer latar belakang berhenti");
    },
    backlog() {
      return lastBacklog;
    },
  };
}
