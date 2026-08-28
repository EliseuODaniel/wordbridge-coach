#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPOSITORY_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
cd "$REPOSITORY_ROOT"

PROJECT_NAME="${WORDBRIDGE_E2E_PROJECT:-wordbridge-e2e}"
API_PORT="${WORDBRIDGE_E2E_API_PORT:-18001}"
FRONTEND_PORT="${WORDBRIDGE_E2E_FRONTEND_PORT:-13008}"
DOCKER_SUBNET="${WORDBRIDGE_E2E_DOCKER_SUBNET:-172.30.0.0/16}"
BASE_URL="http://127.0.0.1:${FRONTEND_PORT}"
API_URL="http://127.0.0.1:${API_PORT}"
SKIP_BUILD=0
PLAYWRIGHT_ARGS=()

usage() {
    echo "Usage: ./scripts/e2e_local.sh [--skip-build] [-- <playwright arguments>]"
    echo
    echo "Runs Playwright against a disposable Compose project and removes its"
    echo "containers, network and named volumes on exit. The main local database"
    echo "is never selected."
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --skip-build)
            SKIP_BUILD=1
            shift
            ;;
        --help)
            usage
            exit 0
            ;;
        --)
            shift
            PLAYWRIGHT_ARGS=("$@")
            break
            ;;
        *)
            PLAYWRIGHT_ARGS+=("$1")
            shift
            ;;
    esac
done

if [[ ! "$PROJECT_NAME" =~ ^[a-z0-9][a-z0-9_-]*$ ]]; then
    echo "Invalid WORDBRIDGE_E2E_PROJECT: ${PROJECT_NAME}"
    exit 1
fi
if [[ "$PROJECT_NAME" == "wordbridge-coach" ]]; then
    echo "Refusing to use the persistent main Compose project for E2E."
    exit 1
fi

for command_name in docker curl npm; do
    if ! command -v "$command_name" >/dev/null 2>&1; then
        echo "Missing required command: ${command_name}"
        exit 1
    fi
done
if ! docker info >/dev/null 2>&1; then
    echo "Docker is not running."
    exit 1
fi

export WORDBRIDGE_API_PORT="$API_PORT"
export WORDBRIDGE_FRONTEND_PORT="$FRONTEND_PORT"
export WORDBRIDGE_DOCKER_SUBNET="$DOCKER_SUBNET"
export ALLOWED_HOSTS="[\"${BASE_URL}\",\"http://localhost:${FRONTEND_PORT}\"]"
COMPOSE_CMD=(docker compose -p "$PROJECT_NAME")

cleanup() {
    echo "Removing disposable E2E stack: ${PROJECT_NAME}"
    "${COMPOSE_CMD[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

wait_for_http() {
    local url="$1"
    local label="$2"
    for _attempt in $(seq 1 90); do
        if curl -fsS "$url" >/dev/null; then
            echo "${label}: OK"
            return 0
        fi
        sleep 2
    done

    echo "${label}: FAILED"
    "${COMPOSE_CMD[@]}" ps || true
    "${COMPOSE_CMD[@]}" logs --tail=120 api frontend db || true
    return 1
}

wait_for_database() {
    for _attempt in $(seq 1 60); do
        if "${COMPOSE_CMD[@]}" exec -T db pg_isready -U ftw_user -d filltheword >/dev/null 2>&1; then
            echo "Database: OK"
            return 0
        fi
        sleep 2
    done
    "${COMPOSE_CMD[@]}" logs --tail=120 db || true
    return 1
}

echo "Resetting disposable E2E stack: ${PROJECT_NAME}"
"${COMPOSE_CMD[@]}" down -v --remove-orphans >/dev/null 2>&1 || true

if [[ "$SKIP_BUILD" -eq 0 ]]; then
    "${COMPOSE_CMD[@]}" build api frontend
fi

"${COMPOSE_CMD[@]}" up -d db
wait_for_database
"${COMPOSE_CMD[@]}" run --rm --no-deps api alembic upgrade head
"${COMPOSE_CMD[@]}" up -d api
wait_for_http "${API_URL}/health" "API"
"${COMPOSE_CMD[@]}" exec -T api python scripts/seed_data.py
"${COMPOSE_CMD[@]}" up -d frontend
wait_for_http "$BASE_URL" "Frontend"

echo "Running Playwright against disposable database at ${BASE_URL}"
CI=1 BASE_URL="$BASE_URL" API_URL="$API_URL" \
    npm --prefix tests/e2e run test:ci -- "${PLAYWRIGHT_ARGS[@]}"
