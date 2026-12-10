#!/usr/bin/env bash
# Smoke-test the manual transcript webhook (n8n must be running + workflow active).
set -euo pipefail

BASE_URL="${N8N_WEBHOOK_BASE:-http://localhost:5678}"
CLIENT_EMAIL="${1:-client@example.com}"

curl -sS -X POST "${BASE_URL}/webhook/manual-transcript-upload" \
  -H 'Content-Type: application/json' \
  -d "$(cat <<EOF
{
  "clientEmail": "${CLIENT_EMAIL}",
  "title": "Manual discovery notes",
  "transcript": "Client wants a modern homepage, dark blue brand colors, clear CTAs, and case studies."
}
EOF
)"
echo
