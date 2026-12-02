#!/usr/bin/env bash

set -euo pipefail

CONTAINER_NAME="starling-datadog-agent"

if docker ps -a --format '{{.Names}}' | grep -qx "${CONTAINER_NAME}"; then
  docker rm -f "${CONTAINER_NAME}" >/dev/null
  echo "Stopped and removed ${CONTAINER_NAME}"
else
  echo "Container ${CONTAINER_NAME} is not running"
fi
