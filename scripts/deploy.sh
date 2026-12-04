#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-/opt/hcmue-management}"
cd "${PROJECT_DIR}"

echo "[HCMUE MS] Backing up database before deploy (if running)..."
if docker ps --format '{{.Names}}' | grep -q '^hcmue-postgres$'; then
  bash scripts/backup.sh || true
fi

echo "[HCMUE MS] Building and starting services (preserving persistent volumes)..."
docker compose up -d --build

echo "[HCMUE MS] Container status:"
docker compose ps
