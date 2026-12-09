# Image service embed: mengubah teks menjadi vektor 384 dimensi secara luring dan mengindeks search_documents.
ARG NODE_VERSION=26.12.0
ARG EMBED_MODEL=onnx-community/granite-embedding-97m-multilingual-r2-ONNX
ARG EMBED_REVISION=536a9f241cb3f02a9c5995a1e708c784bd274859
ARG EMBED_DTYPE=fp32
ARG EMBED_POOLING=cls
ARG EMBED_QUERY_PREFIX=
ARG EMBED_PASSAGE_PREFIX=

FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app
# Node 26 tidak menyertakan corepack; pasang pnpm langsung lewat npm seperti Dockerfile utama.
RUN npm install --global --allow-scripts=pnpm pnpm@12.8.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod
# Pangkas binary onnxruntime untuk sistem operasi dan arsitektur selain linux/<arch target>.
RUN node --input-type=module -e '\
import fs from "node:fs"; \
import path from "node:path"; \
const pnpmDir = "node_modules/.pnpm"; \
for (const entry of fs.readdirSync(pnpmDir)) { \
  if (!entry.startsWith("onnxruntime-node@")) continue; \
  const base = path.join(pnpmDir, entry, "node_modules/onnxruntime-node/bin/napi-v6"); \
  if (!fs.existsSync(base)) continue; \
  for (const plat of fs.readdirSync(base)) { \
    const platPath = path.join(base, plat); \
    if (plat !== "linux") { \
      fs.rmSync(platPath, { recursive: true, force: true }); \
      continue; \
    } \
    for (const arch of fs.readdirSync(platPath)) { \
      if (arch !== process.arch) { \
        fs.rmSync(path.join(platPath, arch), { recursive: true, force: true }); \
      } \
    } \
  } \
}'
COPY *.mjs ./
ARG EMBED_MODEL
ARG EMBED_REVISION
ARG EMBED_DTYPE
ARG EMBED_POOLING
ARG EMBED_QUERY_PREFIX
ARG EMBED_PASSAGE_PREFIX
ENV EMBED_MODEL=${EMBED_MODEL} \
    EMBED_REVISION=${EMBED_REVISION} \
    EMBED_DTYPE=${EMBED_DTYPE} \
    EMBED_POOLING=${EMBED_POOLING} \
    EMBED_QUERY_PREFIX=${EMBED_QUERY_PREFIX} \
    EMBED_PASSAGE_PREFIX=${EMBED_PASSAGE_PREFIX}
# Unduhan dengan revisi tersimpan di /models/<model>/<revisi>/, sedangkan pencarian luring saat runtime
# membaca /models/<model>/. Salin isinya ke sana, lalu buktikan model bisa dipakai tanpa internet.
RUN ALLOW_DOWNLOAD=1 node download.mjs \
 && cp -r "/models/${EMBED_MODEL}/${EMBED_REVISION}/." "/models/${EMBED_MODEL}/" \
 && node download.mjs

FROM node:${NODE_VERSION}-bookworm-slim AS runtime
WORKDIR /app
ARG EMBED_MODEL
ARG EMBED_REVISION
ARG EMBED_DTYPE
ARG EMBED_POOLING
ARG EMBED_QUERY_PREFIX
ARG EMBED_PASSAGE_PREFIX
ENV NODE_ENV=production \
    EMBED_MODEL=${EMBED_MODEL} \
    EMBED_REVISION=${EMBED_REVISION} \
    EMBED_DTYPE=${EMBED_DTYPE} \
    EMBED_POOLING=${EMBED_POOLING} \
    EMBED_QUERY_PREFIX=${EMBED_QUERY_PREFIX} \
    EMBED_PASSAGE_PREFIX=${EMBED_PASSAGE_PREFIX}
# Pastikan berkas aplikasi dan cache model di /models dapat dibaca user node (uid 1000).
COPY --from=deps --chown=node:node /app /app
COPY --from=deps --chown=node:node /models /models
USER node
EXPOSE 8080
# Compose mendefinisikan healthcheck sendiri.
HEALTHCHECK NONE
CMD ["node", "server.mjs"]
