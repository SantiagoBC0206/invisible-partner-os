
#!/usr/bin/env bash
# Controlled deployment of Supabase.
# Explicit authorization is required before modifying the remote project.

set -Eeuo pipefail

echo "========================================"
echo " INVISIBLE PARTNER OS - SUPABASE DEPLOY"
echo "========================================"

# Mandatory protection against accidental execution.
if [[ "${CONFIRM_SUPABASE_DEPLOY:-}" != "DEPLOY" ]]; then
  echo "ERROR: Deployment not authorized."
  echo "Set CONFIRM_SUPABASE_DEPLOY=DEPLOY to continue."
  exit 1
fi

# Required credentials.
: "${SUPABASE_ACCESS_TOKEN:?Missing SUPABASE_ACCESS_TOKEN}"
: "${SUPABASE_PROJECT_REF:?Missing SUPABASE_PROJECT_REF}"
: "${SUPABASE_DB_PASSWORD:?Missing SUPABASE_DB_PASSWORD}"

# Reject example configuration.
if [[ "${SUPABASE_PROJECT_REF}" == "YOUR-PROJECT-REF" ]]; then
  echo "ERROR: SUPABASE_PROJECT_REF contains an example value."
  exit 1
fi

# Require all Hotmart credentials if any are provided.
if [[ -n "${HOTMART_CLIENT_ID:-}" || -n "${HOTMART_CLIENT_SECRET:-}" || -n "${HOTMART_WEBHOOK_TOKEN:-}" ]]; then
  : "${HOTMART_CLIENT_ID:?Missing HOTMART_CLIENT_ID}"
  : "${HOTMART_CLIENT_SECRET:?Missing HOTMART_CLIENT_SECRET}"
  : "${HOTMART_WEBHOOK_TOKEN:?Missing HOTMART_WEBHOOK_TOKEN}"

  if [[ "${HOTMART_WEBHOOK_TOKEN}" == "change-me" ]]; then
    echo "ERROR: HOTMART_WEBHOOK_TOKEN cannot use the example value."
    exit 1
  fi
fi

echo
echo "Remote project: ${SUPABASE_PROJECT_REF}"
echo "Pending migrations will be reviewed before application."
echo "Edge Functions will be deployed after migrations."
echo "Credentials will not be displayed."
echo

# Link the remote project.
npx supabase link \
  --project-ref "${SUPABASE_PROJECT_REF}" \
  -p "${SUPABASE_DB_PASSWORD}"

# Review pending migrations without applying them.
echo "Checking pending migrations..."
npx supabase db push --dry-run

# Apply migrations after explicit authorization.
echo "Applying remote migrations..."
npx supabase db push

# Configure Hotmart secrets only when all values are present.
if [[ -n "${HOTMART_CLIENT_ID:-}" ]]; then
  echo "Configuring Hotmart secrets..."
  npx supabase secrets set \
    HOTMART_CLIENT_ID="${HOTMART_CLIENT_ID}" \
    HOTMART_CLIENT_SECRET="${HOTMART_CLIENT_SECRET}" \
    HOTMART_WEBHOOK_TOKEN="${HOTMART_WEBHOOK_TOKEN}"
else
  echo "Hotmart credentials not configured. Skipping Hotmart secrets."
fi

# APP_URL is optional.
if [[ -n "${APP_URL:-}" ]]; then
  npx supabase secrets set APP_URL="${APP_URL}"
fi

# Deploy Edge Functions.
echo "Deploying Edge Functions..."

npx supabase functions deploy hotmart-webhook --no-verify-jwt
npx supabase functions deploy hotmart-sync
npx supabase functions deploy fx-rates
npx supabase functions deploy backup-export
npx supabase functions deploy admin-invite

echo
echo "Supabase deployment completed."
echo "Hotmart webhook endpoint:"
echo "https://${SUPABASE_PROJECT_REF}.supabase.co/functions/v1/hotmart-webhook?ws=<WORKSPACE_UUID>"
