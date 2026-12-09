#!/usr/bin/env bash
# Entrypoint service migrate. Menyiapkan role, menjalankan migrasi yang belum pernah dijalankan,
# mengisi data contoh bila diminta, lalu diam. Healthy = /tmp/migrated ada.
# Skrip ini tidak pernah keluar: kalau keluar, restart policy membuatnya berulang terus dan
# `docker compose up --wait` menunggu selamanya. Gagal = container tetap hidup tetapi unhealthy.
set -o pipefail

rm -f /tmp/migrated /tmp/failed

say() { printf '{"time":"%s","level":"%s","msg":"%s"}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" "$2"; }

script() {
    echo "SET client_min_messages = warning;"
    echo "SELECT pg_advisory_lock(hashtext('kumpul.migrate')) AS locked \\gset"
    echo "CREATE TABLE IF NOT EXISTS public.schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());"
    for file in /db/migrations/*.sql; do
        version=$(basename "$file" .sql)
        echo "SELECT NOT EXISTS (SELECT 1 FROM public.schema_migrations WHERE version = '$version') AS pending \\gset"
        echo '\if :pending'
        echo "\\echo migrate: $version"
        echo "BEGIN;"
        echo "\\i $file"
        echo "INSERT INTO public.schema_migrations (version) VALUES ('$version');"
        echo "COMMIT;"
        echo '\endif'
    done
    if [ "${SEED_DEMO:-0}" = "1" ]; then
        echo "SELECT NOT EXISTS (SELECT 1 FROM public.users WHERE password_hash IS NOT NULL) AS seed \\gset"
        echo '\if :seed'
        echo '\echo migrate: seed'
        echo "BEGIN;"
        echo "\\i /db/seed/demo.sql"
        echo "COMMIT;"
        echo '\endif'
    fi
    echo "SELECT pg_advisory_unlock(hashtext('kumpul.migrate')) AS unlocked \\gset"
}

run() {
    if [ -z "${APP_DB_PASSWORD:-}" ] || [ -z "${WORKER_DB_PASSWORD:-}" ]; then
        say error "APP_DB_PASSWORD dan WORKER_DB_PASSWORD wajib diisi"
        return 1
    fi
    local tries=0
    until pg_isready -q; do
        tries=$((tries + 1))
        if [ "$tries" -ge 60 ]; then
            say error "database tidak siap setelah 120 detik"
            return 1
        fi
        sleep 2
    done
    psql -X -q -v ON_ERROR_STOP=1 -f /db/roles.sql || return 1
    script | psql -X -q -v ON_ERROR_STOP=1 -f - || return 1
}

if run; then
    touch /tmp/migrated
    say info "migrasi selesai"
else
    touch /tmp/failed
    say error "migrasi gagal; container tetap berjalan dalam keadaan unhealthy"
fi

# Tetap hidup supaya healthcheck bisa membaca hasilnya. trap supaya SIGTERM langsung menghentikan.
trap 'exit 0' TERM INT
tail -f /dev/null &
wait $!
