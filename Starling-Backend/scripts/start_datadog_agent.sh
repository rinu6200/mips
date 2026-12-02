#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ROOT_DIR}/.env.local"
CONTAINER_NAME="starling-datadog-agent"
AGENT_IMAGE="gcr.io/datadoghq/agent:7"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "Missing ${ENV_FILE}"
  echo "Add Datadog variables (including DD_API_KEY) to .env.local."
  exit 1
fi

set -a
source "${ENV_FILE}"
set +a

DD_HOSTNAME_VALUE="${DD_HOSTNAME:-starling-local}"

if docker ps -a --format '{{.Names}}' | grep -qx "${CONTAINER_NAME}"; then
  echo "Removing existing container ${CONTAINER_NAME}"
  docker rm -f "${CONTAINER_NAME}" >/dev/null
fi

echo "Starting Datadog Agent container ${CONTAINER_NAME}"
docker run -d \
  --name "${CONTAINER_NAME}" \
  --hostname "${DD_HOSTNAME_VALUE}" \
  --env-file "${ENV_FILE}" \
  -e DD_APM_ENABLED=true \
  -e DD_APM_NON_LOCAL_TRAFFIC=true \
  -e DD_HOSTNAME="${DD_HOSTNAME_VALUE}" \
  -e DD_PROCESS_AGENT_ENABLED=false \
  -e DD_LOGS_ENABLED=false \
  -p 127.0.0.1:8126:8126/tcp \
  -p 127.0.0.1:8125:8125/udp \
  "${AGENT_IMAGE}" >/dev/null

sleep 3

if docker ps --format '{{.Names}}' | grep -qx "${CONTAINER_NAME}"; then
  echo "Datadog Agent is running on 127.0.0.1:8126"
else
  echo "Datadog Agent failed to stay up. Recent logs:"
  docker logs "${CONTAINER_NAME}" | tail -n 40
  exit 1
fi
