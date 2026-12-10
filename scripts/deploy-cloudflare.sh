#!/usr/bin/env bash
# Build y despliegue directo a Cloudflare Pages.
# Requiere: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_PAGES_PROJECT
# y las variables VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.
set -euo pipefail

if [[ "${CONFIRM_CLOUDFLARE_DEPLOY:-}" != "DEPLOY" ]]; then
  echo "ERROR: Publicación no autorizada."
  echo "Define CONFIRM_CLOUDFLARE_DEPLOY=DEPLOY para continuar."
  exit 1
fi

: "${CLOUDFLARE_API_TOKEN:?Falta CLOUDFLARE_API_TOKEN}"
: "${CLOUDFLARE_ACCOUNT_ID:?Falta CLOUDFLARE_ACCOUNT_ID}"
: "${CLOUDFLARE_PAGES_PROJECT:?Falta CLOUDFLARE_PAGES_PROJECT}"
: "${VITE_SUPABASE_URL:?Falta VITE_SUPABASE_URL}"
: "${VITE_SUPABASE_ANON_KEY:?Falta VITE_SUPABASE_ANON_KEY}"

if [[ "${VITE_SUPABASE_URL}" == *"example.supabase.co"* || "${VITE_SUPABASE_URL}" == *"YOUR-PROJECT"* ]]; then
  echo "ERROR: VITE_SUPABASE_URL contiene un valor de ejemplo."
  exit 1
fi

if [[ "${VITE_SUPABASE_ANON_KEY}" == "example-anon-key" || "${VITE_SUPABASE_ANON_KEY}" == "YOUR-ANON-PUBLISHABLE-KEY" ]]; then
  echo "ERROR: VITE_SUPABASE_ANON_KEY contiene un valor de ejemplo."
  exit 1
fi

if [[ "${VITE_SUPABASE_ANON_KEY}" == *"service_role"* || "${VITE_SUPABASE_ANON_KEY}" == sb_secret_* ]]; then
  echo "ERROR: Una clave privada de Supabase no puede usarse en el frontend."
  exit 1
fi

echo "→ Instalando dependencias"
npm ci

echo "→ Construyendo"
npm run build

test -f dist/index.html
test -f dist/manifest.webmanifest
test -f dist/sw.js

echo "→ Publicando en Cloudflare Pages"
npx wrangler pages deploy dist --project-name "${CLOUDFLARE_PAGES_PROJECT}" --branch main
