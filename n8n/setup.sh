#!/usr/bin/env bash
# Loads credentials (from n8n/.env) and workflows into the running n8n, then activates them.
# Secrets go through stdin into n8n's encrypted store. They never touch the workflow files.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . n8n/.env; set +a
compose() { docker compose --env-file n8n/.env "$@"; }

node -e '
const e = process.env;
console.log(JSON.stringify([
  { id: "lendloopVerify01", name: "LendLoop: Convex to n8n", type: "crypto", data: { hmacSecret: e.CONVEX_TO_N8N_SECRET } },
  { id: "lendloopSign0001", name: "LendLoop: n8n to Convex", type: "crypto", data: { hmacSecret: e.N8N_TO_CONVEX_SECRET } },
  { id: "lendloopSmtp0001", name: "LendLoop: SMTP", type: "smtp", data: {
    host: e.SMTP_HOST, port: Number(e.SMTP_PORT), user: e.SMTP_USER, password: e.SMTP_PASSWORD,
    secure: e.SMTP_SECURE === "true", disableStartTls: e.SMTP_SECURE !== "true" } },
]))' | compose exec -T n8n sh -c '
  umask 077; f=$(mktemp); trap "rm -f $f" EXIT; cat > "$f"; n8n import:credentials --input="$f"'

for id_file in lendloopErrors01:error-handler lendloopNotify01:request-notification lendloopOverdue1:overdue-reminders; do
  sed "s|__CONVEX_SITE_URL__|${CONVEX_SITE_URL}|g" "n8n/workflows/${id_file#*:}.json" | compose exec -T n8n sh -c '
    f=$(mktemp); trap "rm -f $f" EXIT; cat > "$f"; n8n import:workflow --input="$f"'
  compose exec -T n8n n8n publish:workflow --id="${id_file%%:*}"
done
compose restart n8n
echo "Workflows are active. n8n: http://localhost:5678  Mailbox: http://localhost:8025"
