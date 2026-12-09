#!/usr/bin/env bash
# Guarda la clave de Google AI Studio en .env.local (no se sube a git) sin mostrarla en pantalla ni en el historial.
#
# Uso:   bash scripts/set-llm-key.sh
# Pide la clave con la entrada oculta; reemplaza la línea GOOGLE_GENERATIVE_AI_API_KEY si ya existe.
# Para PRODUCCIÓN la clave va en el panel de Vercel (Settings → Environment Variables), no por este script.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! git check-ignore -q .env.local; then
  echo "Abortado: .env.local no está ignorado por git." >&2
  exit 1
fi

read -r -s -p "Clave de Google AI Studio (no se muestra): " key
echo
if [ -z "$key" ]; then
  echo "No se ingresó ninguna clave." >&2
  exit 1
fi

touch .env.local
tmp="$(mktemp)"
grep -v '^GOOGLE_GENERATIVE_AI_API_KEY=' .env.local > "$tmp" || true
printf 'GOOGLE_GENERATIVE_AI_API_KEY=%s\n' "$key" >> "$tmp"
cat "$tmp" > .env.local
rm -f "$tmp"
chmod 600 .env.local
echo "Listo: GOOGLE_GENERATIVE_AI_API_KEY guardada en .env.local."
