#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../python"
python3 -m pip install -r requirements.txt
exec python3 bridge.py "$@"
