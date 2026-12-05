#!/usr/bin/env bash
# E2E de MiONG Fase 3 contra el servidor REAL (`next start`): ruteo por Host, sesión entre ONG, caché A/B,
# spoofing, webhook (firmado con el secreto guardado de una ONG de prueba) y cron (con secret válido). En primer plano: compila en .next-e2e (no toca el .next del `next dev`), levanta
# el servidor en 127.0.0.1:$E2E_PORT, corre vitest (tests/e2e) y MATA el servidor siempre. Dos pasadas: TENANT_DB_MODE=jwt y filter.
# Requisitos: Supabase LOCAL arriba (`pnpm db:start`). Se niega a correr contra una base que no sea local.
# Uso: pnpm e2e:f3 [--keep-build]  (conserva .next-e2e y lo reutiliza en la próxima corrida; sin flag se borra al terminar)     (E2E_PORT=3219 por defecto; E2E_MODES="jwt filter")
set -u
cd "$(dirname "$0")/.."
PORT="${E2E_PORT:-3219}"
MODES="${E2E_MODES:-jwt filter}"
export NEXT_DIST_DIR=.next-e2e

eval "$(pnpm exec supabase status -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY|JWT_SECRET)=')"
case "${API_URL:-}" in
  http://127.0.0.1:*|http://localhost:*) ;;
  *) echo "E2E: Supabase local no disponible o API_URL no es local (${API_URL:-vacía}). ¿Corriste pnpm db:start?"; exit 2 ;;
esac
# Todo por entorno del proceso (gana sobre .env.local, que apunta al proyecto hospedado: no se lee ni se edita).
export NEXT_PUBLIC_SUPABASE_URL="$API_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" SUPABASE_JWT_SECRET="$JWT_SECRET"
export MIONG_ROOT_DOMAIN=localhost PLATFORM_HOST=plataforma.localhost RATE_LIMIT_PEPPER=e2e
export TENANT_HEADER_SECRET="$(openssl rand -base64 48)"
# Se niega a seguir si la base no es local (los secretos de prueba se guardan cifrados en tenant_integrations).
case "$NEXT_PUBLIC_SUPABASE_URL" in
  http://127.0.0.1:*|http://localhost:*) ;;
  *) echo "E2E: NEXT_PUBLIC_SUPABASE_URL no es local (${NEXT_PUBLIC_SUPABASE_URL})."; exit 2 ;;
esac
# Meta ya no se configura por variables de entorno: las credenciales de prueba se siembran en tenant_integrations
# (cifradas con la clave de este script) en tests/e2e/global-setup.ts. Secretos y clave aleatorios por corrida.
export CRON_SECRET="e2e-cron-$(openssl rand -hex 12)"
export INTEGRATIONS_KEK_1="$(openssl rand -base64 32)" INTEGRATIONS_KEK_CURRENT=1
export E2E_META_APP_SECRET_A="e2e-appsecret-a-$(openssl rand -hex 12)" E2E_META_VERIFY_TOKEN_A="e2e-verify-a-$(openssl rand -hex 6)"
export E2E_META_APP_SECRET_LEGACY="e2e-appsecret-tgg-$(openssl rand -hex 12)" E2E_META_VERIFY_TOKEN_LEGACY="e2e-verify-tgg-$(openssl rand -hex 6)"
export RESEND_API_KEY= AI_GATEWAY_API_KEY=
unset DEV_TENANT_SLUG # NODE_ENV=production en `next start`: sin ONG por defecto
export E2E_BASE_URL="http://127.0.0.1:$PORT" E2E_PLATFORM_HOST=plataforma.localhost

if lsof -i ":$PORT" >/dev/null 2>&1; then echo "E2E: el puerto $PORT está ocupado (E2E_PORT=otro)."; exit 2; fi

LOGS="$(mktemp -d)"
SERVER=""
stop_server() {
  if [ -n "$SERVER" ]; then
    kill "$SERVER" 2>/dev/null
    for _ in $(seq 1 20); do kill -0 "$SERVER" 2>/dev/null || break; sleep 0.25; done
    kill -9 "$SERVER" 2>/dev/null
    wait "$SERVER" 2>/dev/null
    SERVER=""
  fi
  # next start deja un hijo: se libera el puerto por si quedó
  for p in $(lsof -ti ":$PORT" 2>/dev/null); do kill -9 "$p" 2>/dev/null; done
}
KEEP=0; [ "${1:-}" = "--no-build" ] && KEEP=1; [ "${1:-}" = "--keep-build" ] && KEEP=1
TSCONFIG_CLEAN=0; git diff --quiet -- tsconfig.json && TSCONFIG_CLEAN=1
cleanup() { stop_server; [ "$TSCONFIG_CLEAN" = 1 ] && git checkout -- tsconfig.json 2>/dev/null; [ "$KEEP" = 1 ] || rm -rf .next-e2e; }
trap cleanup EXIT
trap 'exit 130' INT TERM

if [ "${1:-}" != "--no-build" ] && [ ! -f .next-e2e/BUILD_ID ]; then
  echo "# build (.next-e2e)"
  TENANT_DB_MODE=filter pnpm exec next build >$LOGS/e2e-f3-build.log 2>&1 || { tail -30 $LOGS/e2e-f3-build.log; echo "FALLÓ el build"; exit 1; }
fi

FAIL=0
for MODE in $MODES; do
  echo "# ===== TENANT_DB_MODE=$MODE ====="
  TENANT_DB_MODE="$MODE" pnpm exec next start -p "$PORT" >$LOGS/e2e-f3-server-"$MODE".log 2>&1 &
  SERVER=$!
  READY=0
  for _ in $(seq 1 60); do curl -s -o /dev/null -H "Host: listo.invalid" "$E2E_BASE_URL/" && { READY=1; break; }; sleep 0.5; done
  if [ "$READY" != 1 ]; then echo "FALLÓ: el servidor no levantó (log: $LOGS/e2e-f3-server-$MODE.log)"; FAIL=1; stop_server; break; fi
  if ! E2E_DB_MODE="$MODE" pnpm exec vitest run -c vitest.e2e.config.ts; then
    FAIL=1
    echo "# --- cola del log del servidor ($MODE) ---"; tail -n "${E2E_LOG_TAIL:-30}" "$LOGS/e2e-f3-server-$MODE.log"
  fi
  stop_server
done
[ "$FAIL" = 0 ] && echo "E2E F3: OK (modos: $MODES)" || echo "E2E F3: FALLÓ"
exit "$FAIL"
