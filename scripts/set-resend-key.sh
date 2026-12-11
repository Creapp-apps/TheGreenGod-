#!/usr/bin/env bash
# Carga la API key de Resend sin mostrarla ni dejarla en el historial.
#
# Uso:   bash scripts/set-resend-key.sh
# - Producción (Vercel): reemplaza RESEND_API_KEY como variable sensible. Después hay que redesplegar.
# - Local: la guarda en .env.local (ignorado por git) si se lo pedís.
# MAIL_FROM no se toca: tiene que ser una dirección del dominio verificado (ej. no-reply@thegreengod.com.ar).
set -euo pipefail
cd "$(dirname "$0")/.."

read -r -s -p "Nueva API key de Resend (no se muestra): " key
echo
if [ -z "$key" ]; then
  echo "No se ingresó ninguna clave." >&2
  exit 1
fi
case "$key" in
  re_*) ;;
  *) echo "Aviso: las claves de Resend empiezan con «re_». Revisá que sea la correcta." >&2 ;;
esac

read -r -p "¿Guardar en Vercel Production? [S/n] " v
if [ "${v:-S}" != "n" ] && [ "${v:-S}" != "N" ]; then
  vercel env rm RESEND_API_KEY production --yes >/dev/null 2>&1 || true
  printf '%s' "$key" | vercel env add RESEND_API_KEY production --sensitive >/dev/null
  echo "Listo: RESEND_API_KEY actualizada en Vercel Production."
  echo "Para que tome efecto hay que redesplegar (un push a main, o: vercel redeploy <url-del-ultimo-deploy>)."
fi

read -r -p "¿Guardar también en .env.local? [s/N] " l
if [ "${l:-N}" = "s" ] || [ "${l:-N}" = "S" ]; then
  if ! git check-ignore -q .env.local; then
    echo "Abortado: .env.local no está ignorado por git." >&2
    exit 1
  fi
  touch .env.local
  tmp="$(mktemp)"
  grep -v '^RESEND_API_KEY=' .env.local > "$tmp" || true
  printf 'RESEND_API_KEY=%s\n' "$key" >> "$tmp"
  cat "$tmp" > .env.local
  rm -f "$tmp"
  chmod 600 .env.local
  echo "Listo: RESEND_API_KEY guardada en .env.local."
fi
