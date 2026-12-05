#!/usr/bin/env bash
# Verifica las cabeceras de caché contra la respuesta REAL de `next start` (spec §6.5), en primer plano:
# compila en .next-verify (no toca el .next del `next dev`), levanta el servidor, hace los curl y lo mata siempre.
# Requisitos: Supabase local arriba (`pnpm exec supabase start`) con la ONG de desarrollo `the-green-god` sembrada.
# Uso: scripts/verify-cache-headers.sh [--no-build]
set -u
cd "$(dirname "$0")/.."
PORT="${PORT:-3217}"
export NEXT_DIST_DIR=.next-verify
eval "$(pnpm exec supabase status -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY|JWT_SECRET)=')"
export NEXT_PUBLIC_SUPABASE_URL="$API_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" SUPABASE_JWT_SECRET="$JWT_SECRET"
export MIONG_ROOT_DOMAIN=localhost PLATFORM_HOST=app.localhost DEV_TENANT_SLUG=the-green-god RATE_LIMIT_PEPPER=verify
export TENANT_HEADER_SECRET="$(openssl rand -base64 48)" TENANT_DB_MODE=filter

[ "${1:-}" = "--no-build" ] || pnpm exec next build >/dev/null || { echo "FALLÓ el build"; rm -rf .next-verify; exit 1; }
pnpm exec next start -p "$PORT" >/dev/null 2>&1 &
SERVER=$!
trap 'kill "$SERVER" 2>/dev/null; wait "$SERVER" 2>/dev/null; rm -rf .next-verify' EXIT
for _ in $(seq 1 40); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.5; done

FAIL=0
hdr() { curl -s --path-as-is -o /dev/null -D - -H "Host: $1" ${3:+-X "$3"} "http://127.0.0.1:$PORT$2" | tr -d '\r'; }
check() { # host path método esperado-vary(1/0) esperado-cache-control(texto o "") [status esperado]
  local out status vary cc ok=1
  out="$(hdr "$1" "$2" "${3:-GET}")"
  status="$(printf '%s\n' "$out" | head -1 | cut -d' ' -f2)"
  vary="$(printf '%s\n' "$out" | grep -i '^vary:' | cut -d' ' -f2-)"
  cc="$(printf '%s\n' "$out" | grep -i '^cache-control:' | cut -d' ' -f2-)"
  if [ "$4" = 1 ]; then printf '%s' "$vary" | grep -qiE '(^|, ?)host(,|$)' || ok=0; fi
  if [ -n "$5" ]; then printf '%s' "$cc" | grep -qi "$5" || ok=0; fi
  if [ -n "${6:-}" ] && [ "$status" != "$6" ]; then ok=0; fi
  [ "$ok" = 1 ] || FAIL=1
  printf '%-4s %-26s %-28s -> %s vary=[%s] cc=[%s]\n' "$([ $ok = 1 ] && echo OK || echo FAIL)" "$1" "$2" "$status" "$vary" "$cc"
}
ONG=the-green-god.localhost
echo "# público (ONG): Vary: Host"
for p in / /catalogo /terminos /guias /guias/reprocann /contacto /turnos /asociarme; do check "$ONG" "$p" GET 1 ""; done
echo "# panel / cuenta / plataforma: Cache-Control private, no-store"
for p in /admin /admin/socios /login /recuperar /invitacion/abc /acceso-denegado; do check "$ONG" "$p" GET 0 "private, no-store"; done
check app.localhost /plataforma/login GET 0 "private, no-store"
check app.localhost /plataforma GET 0 "private, no-store"
echo "# otro Host: no hereda nada de una ONG; host desconocido: 404 uniforme"
check desconocido.com / GET 1 "private, no-store"
echo "# rutas dinámicas con extensión (antes el matcher las dejaba pasar sin Host: 500) y archivos de public/"
check desconocido.com /guias/reprocann.png GET 0 "private, no-store" 404
check desconocido.com /asociarme/firmar/x.xml GET 0 "private, no-store" 404
check "$ONG" /guias/reprocann.png GET 1 "" 404
check "$ONG" /asociarme/firmar/x.xml GET 1 "" 200
check desconocido.com /landing/bokeh.webp GET 0 "" 200
check desconocido.com /miong/logo-texto.png GET 0 "" 200
check "$ONG" /miong/favicon.png GET 0 "" 200
echo "# normalización de rutas (curl --path-as-is): un matcher exento no puede dejar pasar el panel sin cabeceras"
check "$ONG" /landing/../admin GET 0 "private, no-store" 307
check "$ONG" /miong/../admin GET 0 "private, no-store" 307
# fuera del matcher del proxy: Next responde 404 (nunca el panel) y no cacheable
check "$ONG" /_next/static/../admin GET 0 "no-store" 404
check desconocido.com /landing/../admin GET 0 "private, no-store" 404
check desconocido.com /_next/static/../admin GET 0 "private, no-store" 404
echo "# ruta inexistente en una ONG"
check "$ONG" /no-existe GET 1 "" 404
exit "$FAIL"
