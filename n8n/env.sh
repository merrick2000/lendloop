#!/usr/bin/env bash
# Creates n8n/.env with fresh secrets. Never overwrites an existing file.
set -euo pipefail
cd "$(dirname "$0")"
if [ -e .env ]; then echo "n8n/.env already exists, left unchanged."; exit 0; fi
umask 077
cat > .env <<EOF
N8N_ENCRYPTION_KEY=$(openssl rand -hex 32)
CONVEX_TO_N8N_SECRET=$(openssl rand -hex 32)
N8N_TO_CONVEX_SECRET=$(openssl rand -hex 32)
# HTTP actions URL of the Convex deployment, as seen from the n8n container.
CONVEX_SITE_URL=http://host.docker.internal:3211
SMTP_HOST=mailpit
SMTP_PORT=1025
SMTP_USER=
SMTP_PASSWORD=
SMTP_SECURE=false
EOF
echo "Created n8n/.env"
