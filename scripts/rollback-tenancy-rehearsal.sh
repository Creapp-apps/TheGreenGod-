#!/usr/bin/env bash
# Reversa de la migración multi-ONG (0054 -> 0026) y ensayo completo con datos. SOLO base local.
#
# Uso (las dos acciones son destructivas: exigen --yes-local):
#   scripts/rollback-tenancy-rehearsal.sh rollback --yes-local    # aplica los bloques de reversa 0054..0026
#   scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local   # ensayo completo (BORRA la base local; termina en 0054)
#
# Los bloques SQL salen de docs/runbooks/tenancy-rollback.md (bloques ```sql rollback-00NN): una sola fuente.
#
# Guardia "solo local" (assert_local_url):
#   - DATABASE_URL es opcional; por defecto, la base de `supabase start`.
#   - Si se da, tiene que tener EXACTAMENTE esta forma, en minúsculas y sin nada después del nombre de la base:
#       postgresql://usuario[:clave]@(127.0.0.1|localhost|[::1]):puerto/base
#     Se rechaza todo lo demás: parámetros (?host=…, ?hostaddr=…), listas de hosts (a,b), otro esquema,
#     mayúsculas, hosts parecidos (localhost.evil.com) y una @ de más.
#   - Antes de conectar se borran PGHOST, PGHOSTADDR, PGSERVICE y PGSERVICEFILE, para que libpq no cambie el host.
#   - Límite: la guardia mira la URL, no adónde llega la conexión. Si 127.0.0.1 o localhost apuntan a otra
#     máquina (túnel SSH, port-forward, /etc/hosts), el script no lo puede saber.
#   - `supabase db reset` y `supabase migration up` (solo en rehearsal) siempre usan la base local del CLI.
#
# El ensayo (rehearsal):
#   1. supabase db reset --version 0025 y carga scripts/tenancy-rehearsal-dataset.sql (datos de TGG).
#   2. Huella A: conteo y md5 por tabla (sin tenant_id). Respaldo con scripts/backup-local.sh.
#   3. supabase migration up (0026..0054 con datos) y scripts/verify-tenant-migration.sql con los conteos de A.
#   4. Respaldo post-migración. Reversa 0054..0026. Huella C: tiene que ser igual a A.
#   5. supabase migration up otra vez y verify otra vez.
#   6. Restaura los dos respaldos en bases aparte y compara conteos y md5 con A (pre) y con B (post).
#   Además compara el esquema después de la reversa con el de 0025, y el de la segunda migración con la primera.
set -euo pipefail

DEFAULT_URL='postgresql://postgres:postgres@127.0.0.1:54322/postgres'

# Devuelve 0 si la URL es local según las reglas de arriba; si no, explica por qué y devuelve 2.
assert_local_url() {
  local url="$1"
  local re='^postgresql://[A-Za-z0-9._-]+(:[A-Za-z0-9._~-]*)?@(127\.0\.0\.1|localhost|\[::1\]):[0-9]{1,5}/[A-Za-z0-9_]+$'
  if [[ "$url" =~ $re ]]; then return 0; fi
  echo "Me niego: DATABASE_URL no es una base local con la forma postgresql://usuario:clave@127.0.0.1|localhost|[::1]:puerto/base (sin parámetros ni varios hosts)." >&2
  return 2
}

# sourced por scripts/test-rollback-guard.sh: solo define las funciones
[[ "${BASH_SOURCE[0]}" != "$0" ]] && return 0

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUNBOOK="$ROOT/docs/runbooks/tenancy-rollback.md"
URL="${DATABASE_URL:-$DEFAULT_URL}"
MODE="${1:-}"
CONFIRM="${2:-}"

# ---------- solo local ----------
assert_local_url "$URL" || exit 2
unset PGHOST PGHOSTADDR PGSERVICE PGSERVICEFILE
case "$MODE" in rollback|rehearsal) ;; *) echo "Uso: $0 rollback|rehearsal --yes-local" >&2; exit 2 ;; esac
[ "$CONFIRM" = "--yes-local" ] || { echo "Esto modifica la base local ($MODE). Para confirmar, agregá --yes-local." >&2; exit 2; }

PSQL="${PSQL:-}"
for c in /opt/homebrew/opt/postgresql@17/bin/psql /usr/lib/postgresql/17/bin/psql psql; do
  [ -z "$PSQL" ] && command -v "$c" >/dev/null 2>&1 && PSQL="$c"
done
PGBIN="$(dirname "$(command -v "$PSQL")")"
q() { "$PSQL" "$URL" -X -q -v ON_ERROR_STOP=1 "$@"; }

block() {  # imprime el bloque de reversa de la migración $1
  awk -v tag="\`\`\`sql rollback-$1" '$0 == tag { f = 1; next } f && /^```$/ { f = 0 } f' "$RUNBOOK"
}

rollback() {
  for n in 0054 0053 0052 0051 0050 0049 0048 0047 0046 0045 0044 0043 0042 0041 0040 0039 0038 0037 0036 0035 0034 0033 0032 0031 0030 0029 0028 0027 0026; do
    local sql; sql="$(block "$n")"
    [ -n "$sql" ] || { echo "Falta el bloque rollback-$n en $RUNBOOK" >&2; exit 3; }
    printf '%s\n' "$sql" | q -f - >/dev/null
    echo "  reversa $n aplicada"
  done
  echo "  migración más nueva registrada: $(q -Atc 'select max(version) from supabase_migrations.schema_migrations')"
}

# huella por tabla: "tabla filas md5 md5_sin_updated_at". md5 de las filas en JSON sin tenant_id, ordenadas;
# la 4.ª columna también ignora updated_at (lo pisan los triggers cuando una migración reescribe una fila).
fingerprint() {
  local url="${1:-$URL}"
  "$PSQL" "$url" -X -q -At -v ON_ERROR_STOP=1 <<'SQL'
select t.tablename || ' ' || x.n || ' ' || x.h || ' ' || x.h2
from pg_tables t,
lateral (
  select (xpath('/row/n/text()', q))[1]::text as n,
         coalesce((xpath('/row/h/text()', q))[1]::text, '-') as h,
         coalesce((xpath('/row/h2/text()', q))[1]::text, '-') as h2
  from query_to_xml(format(
    'select count(*) as n, md5(string_agg(j, E''\n'' order by j)) as h, md5(string_agg(j2, E''\n'' order by j2)) as h2
       from (select (to_jsonb(r) - ''tenant_id'')::text j, (to_jsonb(r) - ''tenant_id'' - ''updated_at'')::text j2 from public.%I r) s',
    t.tablename), false, true, '') q
) x
where t.schemaname = 'public' and t.tablename not in ('tenants', 'tenant_domains', 'tenant_counters')
union all
select 'auth.users ' || count(*) || ' ' || coalesce(md5(string_agg(id::text || email || raw_app_meta_data::text, ',' order by id)), '-') || ' -'
from auth.users
order by 1;
SQL
}

schema() {  # esquema de public, auth y storage + extensiones y rol tenant_service, ordenado (sin ruido de pg_dump)
  { "$PGBIN/pg_dump" --schema-only --schema=public --schema=storage --schema=auth "$URL"
    "$PSQL" "$URL" -X -At -c "select 'ext ' || extname || ' ' || extnamespace::regnamespace from pg_extension" \
      -c "select 'role ' || rolname from pg_roles where rolname = 'tenant_service'" \
      -c "select 'defacl ' || pg_get_userbyid(defaclrole) || ' ' || coalesce(defaclnamespace::regnamespace::text, '-') || ' ' || defaclobjtype::text || ' ' || defaclacl::text from pg_default_acl"
  } | grep -v 'pg_attver\|^\\restrict\|^\\unrestrict\|^-- Dumped' | sort
}

compare_schema() {  # $1 = referencia, $2 = actual, $3 = descripción
  if diff "$1" "$2" > "$2.diff"; then echo "  esquema $3: idéntico"
  else echo "  esquema $3: DISTINTO ($(grep -c '^[<>]' "$2.diff") líneas, ver $2.diff)"; return 1; fi
}

counts_json() {  # {"tabla": filas} a partir de una huella
  awk 'BEGIN { printf "{" } $1 !~ /\./ { printf "%s\"%s\": %s", (n++ ? ", " : ""), $1, $2 } END { print "}" }' "$1"
}

verify() {
  q -v expected="$1" < "$ROOT/scripts/verify-tenant-migration.sql" 2>&1 | sed -E 's/^(psql:[^ ]*: )?NOTICE:  //' | grep -v '^DO$\|^ROLLBACK$'
}

rehearsal() {
  local work; work="$(mktemp -d "${TMPDIR:-/tmp}/tenancy-rehearsal.XXXXXX")"
  echo "== Ensayo de reversa (archivos en $work)"
  cd "$ROOT"

  echo "== 1. base en 0025 + datos de TGG"
  npx supabase db reset --version 0025 >/dev/null 2>&1
  schema > "$work/schema-0025.txt"
  q -f "$ROOT/scripts/tenancy-rehearsal-dataset.sql" >/dev/null
  fingerprint > "$work/A.txt"
  echo "  huella A (0025 con datos):"; sed 's/^/    /' "$work/A.txt"
  echo "== 2. respaldo antes de migrar"
  BACKUP_DATABASE_URL="$URL" "$ROOT/scripts/backup-local.sh" "$work/pre" | sed 's/^/  /'

  echo "== 3. migración hacia adelante con datos (0026..0054)"
  npx supabase migration up >/dev/null 2>&1
  echo "  versión: $(q -Atc 'select max(version) from supabase_migrations.schema_migrations')"
  verify "$(counts_json "$work/A.txt")" | sed 's/^/  /' | tee "$work/verify-1.txt" | grep -v '^  INFO\|^  PASS  conteo' || true
  grep -q 'RESULTADO: PASS' "$work/verify-1.txt" || { echo "verify falló después de migrar" >&2; exit 4; }
  schema > "$work/schema-head.txt"
  fingerprint > "$work/B.txt"
  echo "  tablas que cambiaron con la migración (sin contar tenant_id):"
  diff <(awk '{print $1, $3}' "$work/A.txt") <(awk '{print $1, $3}' "$work/B.txt") | awk '/^>/ {print "    " $2}' || true
  BACKUP_DATABASE_URL="$URL" "$ROOT/scripts/backup-local.sh" "$work/post" | sed 's/^/  /'

  echo "== 4. reversa 0054..0026"
  rollback
  schema > "$work/schema-0025-bis.txt"
  compare_schema "$work/schema-0025.txt" "$work/schema-0025-bis.txt" "después de la reversa vs 0025" || exit 8
  fingerprint > "$work/C.txt"
  if diff "$work/A.txt" "$work/C.txt" > "$work/A-vs-C.diff"; then
    echo "  huella C = huella A: datos de TGG idénticos a antes de migrar"
  else
    echo "  huella C distinta de A en:"
    join <(sort "$work/A.txt") <(sort "$work/C.txt") | awk '$3 != $6 || $2 != $5 {
      if ($2 == $5 && $4 == $7) print "    " $1 ": solo cambia updated_at (las demás columnas son idénticas)";
      else { print "    " $1 ": DATOS DISTINTOS"; bad = 1 } } END { exit bad }' \
      || { echo "La reversa cambió datos de TGG" >&2; exit 6; }
  fi

  echo "== 5. de nuevo hacia adelante"
  npx supabase migration up >/dev/null 2>&1
  verify "$(counts_json "$work/A.txt")" | sed 's/^/  /' > "$work/verify-2.txt"
  grep 'FAIL\|RESULTADO' "$work/verify-2.txt"
  grep -q 'RESULTADO: PASS' "$work/verify-2.txt" || { echo "verify falló al reaplicar" >&2; exit 5; }
  schema > "$work/schema-head-bis.txt"
  compare_schema "$work/schema-head.txt" "$work/schema-head-bis.txt" "al reaplicar vs primera migración" || exit 7

  echo "== 6. restaurar los respaldos en bases aparte y comparar conteos"
  local base="${URL%/*}"
  for which in pre post; do
    local db="rehearsal_restore_$which" dump; dump="$(ls "$work/$which"/*.dump)"
    "$PSQL" "$URL" -X -q -c "set client_min_messages = warning" -c "drop database if exists $db" -c "create database $db"
    "$PSQL" "$base/$db" -X -q -c "create schema if not exists extensions" \
      -c "create extension if not exists pgcrypto schema $([ "$which" = pre ] && echo public || echo extensions)" \
      -c "create extension if not exists btree_gist schema $([ "$which" = pre ] && echo public || echo extensions)"
    "$PGBIN/pg_restore" --no-owner --no-privileges -d "$base/$db" "$dump" 2> "$work/restore-$which.log" || true
    echo "  $which: errores de pg_restore: $(grep -c 'error:' "$work/restore-$which.log" || true) (ver $work/restore-$which.log)"
    fingerprint "$base/$db" > "$work/R-$which.txt"
    local ref="$work/A.txt"; [ "$which" = post ] && ref="$work/B.txt"
    if diff <(awk '{print $1, $2, $3}' "$ref") <(awk '{print $1, $2, $3}' "$work/R-$which.txt") >/dev/null; then
      echo "  $which: conteos y md5 idénticos a la base de origen ($(wc -l < "$ref" | tr -d ' ') tablas)"
    else
      echo "  $which: DISTINTO de la base de origen:"
      diff <(awk '{print $1, $2, $3}' "$ref") <(awk '{print $1, $2, $3}' "$work/R-$which.txt") | sed 's/^/    /'
      exit 9
    fi
    "$PSQL" "$URL" -X -q -c "drop database $db"
  done
  echo "== Fin. La base local quedó en 0050 con los datos de ensayo: correr 'pnpm db:reset' para dejarla limpia."
}

case "$MODE" in
  rollback) rollback ;;
  rehearsal) rehearsal ;;
esac
