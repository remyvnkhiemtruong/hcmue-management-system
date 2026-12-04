#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-/opt/hcmue-management}"
BACKUP_DIR="${PROJECT_DIR}/backups"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_FILE="${BACKUP_DIR}/hcmue_db_${TIMESTAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

source "${PROJECT_DIR}/.env"
docker exec hcmue-postgres pg_dump -U "${POSTGRES_USER:-hcmue_app}" "${POSTGRES_DB:-hcmue_management}" | gzip > "${BACKUP_FILE}"
chmod 600 "${BACKUP_FILE}"

find "${BACKUP_DIR}" -type f -name "hcmue_db_*.sql.gz" -mtime +"${RETENTION_DAYS}" -delete
echo "[HCMUE MS] Backup completed: ${BACKUP_FILE}"
