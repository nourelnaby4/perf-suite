#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

usage() {
  echo "Usage: $0 <profile.env> <case> [-- extra k6 args]"
  echo "Example: $0 profiles/example-project.env load"
  echo "Available cases:"
  find "${SCRIPT_DIR}/scripts/cases" -maxdepth 1 -name '*.js' -exec basename {} .js \; | sort | sed 's/^/  - /'
  exit 1
}

if [[ $# -lt 2 ]]; then
  usage
fi

PROFILE_FILE="$1"
CASE_NAME="$2"
shift 2

EXTRA_K6_ARGS=()
if [[ $# -gt 0 ]]; then
  if [[ "$1" == "--" ]]; then
    shift
  fi
  EXTRA_K6_ARGS=("$@")
fi

if [[ ! -f "${PROFILE_FILE}" ]]; then
  echo "Error: Profile file not found: ${PROFILE_FILE}" >&2
  exit 1
fi

CASE_FILE="${SCRIPT_DIR}/scripts/cases/${CASE_NAME}.js"
if [[ ! -f "${CASE_FILE}" ]]; then
  echo "Error: Test case not found: ${CASE_FILE}" >&2
  usage
fi

read_env_value() {
  local key="$1"
  local default_val="${2:-}"
  local line val
  line="$(grep -E "^[[:space:]]*${key}=" "${PROFILE_FILE}" | tail -n 1 || true)"
  if [[ -z "${line}" ]]; then
    echo "${default_val}"
    return
  fi
  val="${line#*=}"
  val="${val%$'\r'}"
  if [[ ( "${val}" == \"*\" && "${val}" == *\" ) || ( "${val}" == \'*\' && "${val}" == *\' ) ]]; then
    val="${val:1:${#val}-2}"
  fi
  echo "${val:-${default_val}}"
}

PROJECT_NAME="$(read_env_value PROJECT_NAME)"
BASE_URL="$(read_env_value BASE_URL)"
ENDPOINT="$(read_env_value ENDPOINT /)"
K6_CONTAINER="${K6_CONTAINER:-$(read_env_value K6_CONTAINER k6-service)}"
ATOP_ENABLED="${ATOP_ENABLED:-$(read_env_value ATOP_ENABLED true)}"
ATOP_INTERVAL="${ATOP_INTERVAL:-$(read_env_value ATOP_INTERVAL 1)}"
ATOP_USE_SUDO="${ATOP_USE_SUDO:-$(read_env_value ATOP_USE_SUDO false)}"

if [[ -z "${PROJECT_NAME}" || -z "${BASE_URL}" ]]; then
  echo "Error: PROJECT_NAME and BASE_URL must be set in ${PROFILE_FILE}." >&2
  exit 1
fi

if ! docker ps --format '{{.Names}}' | grep -qx "${K6_CONTAINER}"; then
  echo "Error: Docker container '${K6_CONTAINER}' is not running." >&2
  echo "Run ./docker-setup.sh first to create and start '${K6_CONTAINER}'." >&2
  exit 1
fi

SAFE_PROJECT="$(printf '%s' "${PROJECT_NAME}" | tr -cs 'A-Za-z0-9._-' '-')"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
RUN_ID="${SAFE_PROJECT}_${CASE_NAME}_${TIMESTAMP}"
RUN_DIR="${SCRIPT_DIR}/results/${RUN_ID}"
mkdir -p "${RUN_DIR}"

ATOP_RAW="${RUN_DIR}/atop.raw"
ATOP_REPORT="${RUN_DIR}/atop-report.txt"
K6_LOG="${RUN_DIR}/k6.log"
SUMMARY_JSON="${RUN_DIR}/summary.json"
SUMMARY_TXT="${RUN_DIR}/summary.txt"
META_FILE="${RUN_DIR}/meta.txt"

ATOP_PID=""
CLEANED_UP=0

stop_atop() {
  if [[ -n "${ATOP_PID}" ]]; then
    if [[ "${ATOP_USE_SUDO}" == "true" ]]; then
      sudo kill -TERM "${ATOP_PID}" 2>/dev/null || true
    else
      kill -TERM "${ATOP_PID}" 2>/dev/null || true
    fi
    wait "${ATOP_PID}" 2>/dev/null || true
    ATOP_PID=""
  fi
}

cleanup() {
  if [[ "${CLEANED_UP}" -eq 1 ]]; then
    return
  fi
  CLEANED_UP=1
  stop_atop
}

trap cleanup EXIT INT TERM

START_ISO="$(date -Iseconds)"
START_HM="$(date +%H:%M)"

echo "============================================================"
echo "Starting performance test"
echo "  Project   : ${PROJECT_NAME}"
echo "  Case      : ${CASE_NAME}"
echo "  Target    : ${BASE_URL}${ENDPOINT}"
echo "  Profile   : ${PROFILE_FILE}"
echo "  Run Dir   : ${RUN_DIR}"
echo "  Start     : ${START_ISO}"
echo "============================================================"

if [[ "${ATOP_ENABLED}" == "true" ]]; then
  if command -v atop >/dev/null 2>&1; then
    if [[ "${ATOP_USE_SUDO}" == "true" ]]; then
      sudo atop -w "${ATOP_RAW}" "${ATOP_INTERVAL}" >/dev/null 2>&1 &
    else
      atop -w "${ATOP_RAW}" "${ATOP_INTERVAL}" >/dev/null 2>&1 &
    fi
    ATOP_PID=$!
    echo "atop recording started (PID: ${ATOP_PID}, interval: ${ATOP_INTERVAL}s -> ${ATOP_RAW})"
  else
    echo "Warning: 'atop' not found on host. Continuing without atop recording." >&2
    ATOP_ENABLED="false"
  fi
fi

set +e
docker exec \
  --env-file "${PROFILE_FILE}" \
  -e "K6_SUMMARY_DIR=/results/${RUN_ID}" \
  -e "K6_CASE=${CASE_NAME}" \
  "${K6_CONTAINER}" \
  k6 run --summary-trend-stats="avg,min,med,max,p(90),p(95),p(99)" "/scripts/cases/${CASE_NAME}.js" "${EXTRA_K6_ARGS[@]}" \
  2>&1 | tee "${K6_LOG}"
K6_EXIT_CODE="${PIPESTATUS[0]}"
set -e

stop_atop

END_ISO="$(date -Iseconds)"
END_HM="$(date +%H:%M)"

cat > "${META_FILE}" <<EOF
PROJECT_NAME=${PROJECT_NAME}
CASE_NAME=${CASE_NAME}
PROFILE_FILE=${PROFILE_FILE}
BASE_URL=${BASE_URL}
ENDPOINT=${ENDPOINT}
START_ISO=${START_ISO}
END_ISO=${END_ISO}
WINDOW=${START_HM}..${END_HM}
K6_EXIT_CODE=${K6_EXIT_CODE}
ATOP_ENABLED=${ATOP_ENABLED}
ATOP_RAW=${ATOP_RAW}
EOF

echo ""
echo "============================================================"
echo "TEST SUMMARY (${RUN_ID})"
echo "============================================================"
echo "Window        : ${START_ISO} -> ${END_ISO}"
if [[ "${K6_EXIT_CODE}" -eq 0 ]]; then
  echo "Status        : PASSED (exit code 0)"
elif [[ "${K6_EXIT_CODE}" -eq 99 ]]; then
  echo "Status        : THRESHOLDS BREACHED (exit code 99)"
else
  echo "Status        : FAILED (exit code ${K6_EXIT_CODE})"
fi

if [[ -f "${SUMMARY_JSON}" ]] && command -v jq >/dev/null 2>&1; then
  jq -r '
    .metrics as $m |
    "RPS           : \((($m.http_reqs.values.rate // 0) * 100 | round) / 100) req/s (total: \($m.http_reqs.values.count // 0))",
    "Error Rate    : \((($m.http_req_failed.values.rate // 0) * 10000 | round) / 100)%",
    "Latency avg   : \((($m.http_req_duration.values.avg // 0) * 100 | round) / 100) ms",
    "Latency p95   : \((($m.http_req_duration.values["p(95)"] // 0) * 100 | round) / 100) ms",
    "Latency p99   : \((($m.http_req_duration.values["p(99)"] // 0) * 100 | round) / 100) ms",
    "Latency max   : \((($m.http_req_duration.values.max // 0) * 100 | round) / 100) ms"
  ' "${SUMMARY_JSON}"
elif [[ -f "${SUMMARY_TXT}" ]]; then
  cat "${SUMMARY_TXT}"
fi

echo "------------------------------------------------------------"
echo "Artifacts:"
echo "  k6 summary  : ${SUMMARY_TXT}"
echo "  k6 JSON     : ${SUMMARY_JSON}"
echo "  k6 full log : ${K6_LOG}"
echo "  Run meta    : ${META_FILE}"

if [[ "${ATOP_ENABLED}" == "true" && -f "${ATOP_RAW}" ]]; then
  COLUMNS=140 atop -r "${ATOP_RAW}" > "${ATOP_REPORT}" 2>/dev/null || true
  echo "  atop raw    : ${ATOP_RAW}"
  echo "  atop text   : ${ATOP_REPORT}"
  echo "------------------------------------------------------------"
  echo "Inspect atop for this exact test window (${START_HM} - ${END_HM}):"
  echo "  Interactive : atop -r \"${ATOP_RAW}\" -b ${START_HM} -e ${END_HM}"
  echo "  CPU / Mem   : atop -r \"${ATOP_RAW}\" -b ${START_HM} -e ${END_HM} -P CPU,MEM"
  echo "  Disk / Net  : atop -r \"${ATOP_RAW}\" -b ${START_HM} -e ${END_HM} -P DSK,NET"
  echo "  Top procs   : atop -r \"${ATOP_RAW}\" -b ${START_HM} -e ${END_HM} -c"
fi
echo "============================================================"

exit "${K6_EXIT_CODE}"
