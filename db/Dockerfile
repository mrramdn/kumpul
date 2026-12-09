# Image service db: PostgreSQL 16 (Alpine, sama dengan volume produksi) ditambah ekstensi pgvector,
# berkas migrasi, dan skrip migrate. Skema dibuat oleh service migrate, bukan oleh init script.
ARG POSTGRES_IMAGE=postgres:16.16-alpine3.25

FROM ${POSTGRES_IMAGE} AS pgvector
ARG PGVECTOR_VERSION=v0.8.7
RUN apk add --no-cache build-base git \
 && git clone --depth 1 --branch "${PGVECTOR_VERSION}" https://github.com/pgvector/pgvector.git /src/pgvector \
 && cd /src/pgvector \
 && make OPTFLAGS="" with_llvm=no \
 && make OPTFLAGS="" with_llvm=no install DESTDIR=/out

FROM ${POSTGRES_IMAGE}
RUN apk add --no-cache bash
COPY --from=pgvector /out/usr/local/ /usr/local/
# Hanya membuat role tanpa login. Dibutuhkan saat backup dipulihkan ke volume kosong.
COPY init/ /docker-entrypoint-initdb.d/
COPY migrations/ /db/migrations/
COPY seed/ /db/seed/
COPY roles.sql /db/roles.sql
COPY --chmod=755 migrate.sh /usr/local/bin/kumpul-migrate
