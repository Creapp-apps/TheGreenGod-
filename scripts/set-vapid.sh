#!/usr/bin/env bash
# Carga las claves VAPID (avisos push) en .env.local y en Vercel (production, preview y development).
# Uso:  bash scripts/set-vapid.sh            -> genera claves nuevas
#       bash scripts/set-vapid.sh --manual   -> te pide pegar las que ya tenés
# Las claves no se imprimen ni se guardan en el repo (.env.local está ignorado por git).
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ "${1:-}" == "--manual" ]]; then
  read -r -p "Public key: " PUB
  read -r -s -p "Private key (no se muestra): " PRIV; echo
else
  OUT=$(npx --yes web-push generate-vapid-keys --json)
  PUB=$(printf '%s' "$OUT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).publicKey))')
  PRIV=$(printf '%s' "$OUT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).privateKey))')
fi
read -r -p "Mail de contacto para VAPID_SUBJECT (ej. soporte@tudominio.com): " MAIL
[[ -n "$PUB" && -n "$PRIV" && -n "$MAIL" ]] || { echo "Falta algún dato." >&2; exit 1; }
SUBJECT="mailto:${MAIL#mailto:}"

# .env.local (reemplaza si ya existían)
touch .env.local
grep -v -E '^(NEXT_PUBLIC_VAPID_PUBLIC_KEY|VAPID_PRIVATE_KEY|VAPID_SUBJECT)=' .env.local > .env.local.tmp || true
{ cat .env.local.tmp; echo "NEXT_PUBLIC_VAPID_PUBLIC_KEY=$PUB"; echo "VAPID_PRIVATE_KEY=$PRIV"; echo "VAPID_SUBJECT=$SUBJECT"; } > .env.local
rm -f .env.local.tmp
echo "✔ .env.local actualizado"

# Vercel: borra la variable si existe y la vuelve a crear (la clave va por stdin, no por argumentos).
put() { # nombre valor sensible(1/0)
  for env in production preview development; do
    vercel env rm "$1" "$env" --yes >/dev/null 2>&1 || true
    if [[ "$3" == "1" && "$env" != "development" ]]; then
      printf '%s' "$2" | vercel env add "$1" "$env" --sensitive >/dev/null
    else
      printf '%s' "$2" | vercel env add "$1" "$env" >/dev/null
    fi
    echo "✔ $1 → $env"
  done
}
put NEXT_PUBLIC_VAPID_PUBLIC_KEY "$PUB" 0
put VAPID_PRIVATE_KEY "$PRIV" 1
put VAPID_SUBJECT "$SUBJECT" 0
echo "Listo. Hacé un redeploy: las variables NEXT_PUBLIC se fijan al compilar."
