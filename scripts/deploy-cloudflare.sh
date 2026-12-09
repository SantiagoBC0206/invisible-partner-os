
#!/usr/bin/env bash
# Controlled deployment of Cloudflare Pages.
# Explicit authorization is required before publishing.

set -Eeuo pipefail

echo "=========================================="
echo " INVISIBLE PARTNER OS - CLOUDFLARE DEPLOY"
echo "=========================================="

# Mandatory protection against accidental publication.
if [[ "${CONFIRM_CLOUDFLARE_DEPLOY:-}" != "DEPLOY" ]]; then
  echo "ERROR: Publication not authorized."
  echo "Set CONFIRM_CLOUDFLARE_DEPLOY=DEPLOY to continue."
  exit 1
fi

# Required configuration.
: "${CLOUDFLARE_API_TOKEN:?Missing CLOUDFLARE_API_TOKEN}"
: "${CLOUDFLARE_ACCOUNT_ID:?Missing CLOUDFLARE_ACCOUNT_ID}"
: "${CLOUDFLARE_PAGES_PROJECT:?Missing CLOUDFLARE_PAGES_PROJECT}"
: "${VITE_SUPABASE_URL:?Missing VITE_SUPABASE_URL}"
: "${VITE_SUPABASE_ANON_KEY:?Missing VITE_SUPABASE_ANON_KEY}"

# Reject example configuration.
if [[ "${VITE_SUPABASE_URL}" == *"example.supabase.co"* || "${VITE_SUPABASE_URL}" == *"YOUR-PROJECT"* ]]; then
  echo "ERROR: VITE_SUPABASE_URL contains an example value."
  exit 1
fi

if [[ "${VITE_SUPABASE_ANON_KEY}" == "example-anon-key" || "${VITE_SUPABASE_ANON_KEY}" == "YOUR-ANON-PUBLISHABLE-KEY" ]]; then
  echo "ERROR: VITE_SUPABASE_ANON_KEY contains an example value."
  exit 1
fi

# Prevent private Supabase credentials from entering the frontend bundle.
if [[ "${VITE_SUPABASE_ANON_KEY}" == *"service_role"* || "${VITE_SUPABASE_ANON_KEY}" == sb_secret_* ]]; then
  echo "ERROR: A private Supabase key cannot be used in the frontend."
  exit 1
fi

echo
echo "Cloudflare Pages project: ${CLOUDFLARE_PAGES_PROJECT}"
echo "Target environment: production"
echo

# Install dependencies from the lockfile.
echo "Installing dependencies..."
npm ci

# Build the production application.
echo "Building application..."
npm run build

# Verify required build artifacts.
test -f dist/index.html
test -f dist/manifest.webmanifest
test -f dist/sw.js

# Publish with the locally pinned Wrangler version.
echo "Publishing to Cloudflare Pages..."
npx wrangler pages deploy dist \
  --project-name "${CLOUDFLARE_PAGES_PROJECT}" \
  --branch main

echo
echo "Cloudflare Pages publication completed."
