#!/usr/bin/env bash
# Despliegue de Supabase: migraciones + secretos + Edge Functions.
# Requiere: SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF, SUPABASE_DB_PASSWORD.
# Opcional: HOTMART_*, APP_URL, ALLOWED_ORIGINS.
set -euo pipefail

if [[ "${CONFIRM_SUPABASE_DEPLOY:-}" != "DEPLOY" ]]; then
  echo "ERROR: Despliegue no autorizado."
  echo "Define CONFIRM_SUPABASE_DEPLOY=DEPLOY para continuar."
  exit 1
fi

: "${SUPABASE_ACCESS_TOKEN:?Falta SUPABASE_ACCESS_TOKEN}"
: "${SUPABASE_PROJECT_REF:?Falta SUPABASE_PROJECT_REF}"
: "${SUPABASE_DB_PASSWORD:?Falta SUPABASE_DB_PASSWORD}"

if [[ "${SUPABASE_PROJECT_REF}" == "YOUR-PROJECT-REF" ]]; then
  echo "ERROR: SUPABASE_PROJECT_REF contiene un valor de ejemplo."
  exit 1
fi

if [[ -n "${HOTMART_CLIENT_ID:-}" || -n "${HOTMART_CLIENT_SECRET:-}" || -n "${HOTMART_WEBHOOK_TOKEN:-}" ]]; then
  : "${HOTMART_CLIENT_ID:?Falta HOTMART_CLIENT_ID}"
  : "${HOTMART_CLIENT_SECRET:?Falta HOTMART_CLIENT_SECRET}"
  : "${HOTMART_WEBHOOK_TOKEN:?Falta HOTMART_WEBHOOK_TOKEN}"
  if [[ "${HOTMART_WEBHOOK_TOKEN}" == "change-me" ]]; then
    echo "ERROR: HOTMART_WEBHOOK_TOKEN no puede usar el valor de ejemplo."
    exit 1
  fi
fi

echo "→ Vinculando proyecto ${SUPABASE_PROJECT_REF}"
npx supabase link --project-ref "${SUPABASE_PROJECT_REF}" -p "${SUPABASE_DB_PASSWORD}"

echo "→ Revisando migraciones pendientes"
npx supabase db push --dry-run

echo "→ Aplicando migraciones"
npx supabase db push

if [[ -n "${HOTMART_CLIENT_ID:-}" && -n "${HOTMART_CLIENT_SECRET:-}" ]]; then
  echo "→ Guardando secretos de Hotmart"
  npx supabase secrets set \
    HOTMART_CLIENT_ID="${HOTMART_CLIENT_ID}" \
    HOTMART_CLIENT_SECRET="${HOTMART_CLIENT_SECRET}" \
    HOTMART_WEBHOOK_TOKEN="${HOTMART_WEBHOOK_TOKEN:-change-me}"
else
  echo "⚠ Hotmart no configurado: las ventas se pueden cargar por CSV o manualmente."
fi

if [[ -n "${APP_URL:-}" ]]; then
  npx supabase secrets set APP_URL="${APP_URL}"
fi
if [[ -n "${ALLOWED_ORIGINS:-}" ]]; then
  npx supabase secrets set ALLOWED_ORIGINS="${ALLOWED_ORIGINS}"
fi

echo "→ Desplegando Edge Functions"
npx supabase functions deploy hotmart-webhook --no-verify-jwt
npx supabase functions deploy hotmart-sync
npx supabase functions deploy fx-rates
npx supabase functions deploy backup-export
npx supabase functions deploy backup-restore
npx supabase functions deploy admin-invite
npx supabase functions deploy assistant

cat <<MSG

✔ Supabase listo.
Hotmart (multicuenta): cada conexión creada en Configuración → Hotmart genera
su propia URL de webhook:
  https://${SUPABASE_PROJECT_REF}.supabase.co/functions/v1/hotmart-webhook?connection=<CONNECTION_UUID>

Copia la URL y el token X-HOTMART-HOTTOK directamente desde la interfaz.
Las variables HOTMART_* globales solo son necesarias para conexiones antiguas.

Recuerda definir APP_URL con la URL pública de Cloudflare Pages y
ALLOWED_ORIGINS con los orígenes permitidos para CORS.
MSG
