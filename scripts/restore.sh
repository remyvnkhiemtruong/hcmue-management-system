#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: $0 <path-to-backup.sql.gz>"
  exit 1
fi

BACKUP_FILE="$1"
PROJECT_DIR="${PROJECT_DIR:-/opt/hcmue-management}"
source "${PROJECT_DIR}/.env"

echo "[HCMUE MS] Restoring database from ${BACKUP_FILE}..."
gunzip -c "${BACKUP_FILE}" | docker exec -i hcmue-postgres psql -U "${POSTGRES_USER:-hcmue_app}" -d "${POSTGRES_DB:-hcmue_management}"
echo "[HCMUE MS] Restore completed."
