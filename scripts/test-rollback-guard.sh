#!/usr/bin/env bash
# Prueba de la guardia "solo local" de scripts/rollback-tenancy-rehearsal.sh (no se conecta a ninguna base).
# Uso: bash scripts/test-rollback-guard.sh   -> sale con 0 si todos los casos dan lo esperado.
set -uo pipefail
# shellcheck source=/dev/null
source "$(dirname "$0")/rollback-tenancy-rehearsal.sh"

fails=0
check() {  # $1 = aceptar|rechazar, $2 = URL
  local got
  if assert_local_url "$2" 2>/dev/null; then got=aceptar; else got=rechazar; fi
  if [ "$got" = "$1" ]; then echo "ok    $1  $2"; else echo "FALLA esperaba $1, dio $got: $2"; fails=$((fails + 1)); fi
}

check aceptar  "$DEFAULT_URL"                                   # sin DATABASE_URL (valor por defecto)
check aceptar  'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
check aceptar  'postgresql://postgres:postgres@localhost:54322/postgres'
check aceptar  'postgresql://postgres@[::1]:54322/postgres'
check rechazar 'postgresql://u@127.0.0.1:1/db?host=evil.com'
check rechazar 'postgresql://u@127.0.0.1:1/db?hostaddr=203.0.113.5'
check rechazar 'postgresql://u@127.0.0.1:1,evil.com:5432/db'
check rechazar 'postgresql://u:p@localhost.evil.com:5432/db'
check rechazar 'postgresql://u:p@127.0.0.1.evil:5432/db'
check rechazar 'postgresql://a@127.0.0.1@evil.com:5432/db'
check rechazar 'POSTGRESQL://U:P@127.0.0.1:54322/POSTGRES'
check rechazar 'postgresql://u:p@LOCALHOST:54322/postgres'
check rechazar 'host=evil dbname=postgres'
check rechazar 'host=127.0.0.1 hostaddr=203.0.113.5 dbname=postgres'
check rechazar 'postgres://u:p@127.0.0.1:54322/postgres'
check rechazar 'postgresql://u:p@127.0.0.1/postgres'
check rechazar 'postgresql://u:p@127.0.0.1:54322/postgres/'
check rechazar 'postgresql://u:p@127.0.0.1:54322/postgres#x'
check rechazar 'postgresql://u:p@db.example.supabase.co:5432/postgres'
check rechazar ''

echo "fallas: $fails"
exit "$fails"
