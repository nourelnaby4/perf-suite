#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NETWORK_NAME="${PERF_NETWORK:-perf-net}"
CONTAINER_NAME="${K6_CONTAINER:-k6-service}"
K6_IMAGE="${K6_IMAGE:-grafana/k6:latest}"

echo "[1/3] Ensuring Docker network '${NETWORK_NAME}' exists..."
if ! docker network inspect "${NETWORK_NAME}" >/dev/null 2>&1; then
  docker network create "${NETWORK_NAME}" >/dev/null
  echo "      Created network '${NETWORK_NAME}'."
else
  echo "      Network '${NETWORK_NAME}' already exists."
fi

echo "[2/3] Ensuring container '${CONTAINER_NAME}' is recreated cleanly..."
if docker ps -a --format '{{.Names}}' | grep -qx "${CONTAINER_NAME}"; then
  docker rm -f "${CONTAINER_NAME}" >/dev/null
fi

mkdir -p "${SCRIPT_DIR}/results"

docker run -d \
  --name "${CONTAINER_NAME}" \
  --network "${NETWORK_NAME}" \
  --restart unless-stopped \
  --init \
  --user "$(id -u):$(id -g)" \
  --add-host=host.docker.internal:host-gateway \
  -v "${SCRIPT_DIR}/scripts:/scripts:ro" \
  -v "${SCRIPT_DIR}/results:/results:rw" \
  -w /scripts \
  --entrypoint tail \
  "${K6_IMAGE}" \
  -f /dev/null >/dev/null

echo "[3/3] Verifying '${CONTAINER_NAME}'..."
docker exec "${CONTAINER_NAME}" k6 version
echo "Ready. Container '${CONTAINER_NAME}' is running on network '${NETWORK_NAME}'."
echo "Tip: Connect another container with: docker network connect ${NETWORK_NAME} <target-container>"
