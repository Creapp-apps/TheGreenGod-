#!/usr/bin/env bash
# Respaldo interino de la base (mientras Supabase esté en plan Free, sin backups automáticos).
# Uso: BACKUP_DATABASE_URL='<url>' scripts/backup-local.sh <DEST_DIR>   (la URL por entorno, no por argumento: no queda en `ps` ni en el historial)
#      o scripts/backup-local.sh <DATABASE_URL> <DEST_DIR> (solo bases locales de prueba)
# Genera <DEST_DIR>/db-AAAAmmdd-HHMMSS.dump (formato custom) y su .sha256. No imprime la contraseña.
set -euo pipefail

if [ -n "${BACKUP_DATABASE_URL:-}" ]; then URL="$BACKUP_DATABASE_URL"; DEST="${1:-}"; else URL="${1:-}"; DEST="${2:-}"; fi
[ -n "$URL" ] && [ -n "$DEST" ] || { echo "Uso: BACKUP_DATABASE_URL=<url> $0 <DEST_DIR>" >&2; exit 2; }
umask 077

PG_DUMP="${PG_DUMP:-}"
if [ -z "$PG_DUMP" ]; then
  for c in /opt/homebrew/opt/postgresql@17/bin/pg_dump /usr/lib/postgresql/17/bin/pg_dump pg_dump; do
    if command -v "$c" >/dev/null 2>&1; then PG_DUMP="$c"; break; fi
  done
fi
[ -n "$PG_DUMP" ] || { echo "Falta pg_dump (versión 17 o superior)." >&2; exit 3; }

mkdir -p "$DEST" || { echo "No se pudo crear el destino: $DEST" >&2; exit 4; }
OUT="$DEST/db-$(date +%Y%m%d-%H%M%S).dump"
"$PG_DUMP" --format=custom --no-owner --no-privileges --schema=public --schema=auth --schema=storage --file="$OUT" "$URL" \
  || { echo "pg_dump falló (revisá la URL y que la versión de pg_dump sea >= la del servidor)." >&2; exit 5; }
shasum -a 256 "$OUT" | awk '{print $1}' > "$OUT.sha256"
echo "OK: $OUT ($(du -h "$OUT" | cut -f1)) sha256=$(cat "$OUT.sha256")"
