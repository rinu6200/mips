#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cd "${ROOT_DIR}"

set -a
if [[ -f "${ROOT_DIR}/.env.local" ]]; then
  source "${ROOT_DIR}/.env.local"
fi
set +a

exec ddtrace-run uvicorn application:app --host 0.0.0.0 --port 8000 --reload
