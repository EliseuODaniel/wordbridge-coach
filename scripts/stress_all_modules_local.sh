#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPOSITORY_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
cd "$REPOSITORY_ROOT"

PROJECT_NAME="${WORDBRIDGE_STRESS_PROJECT:-wordbridge-allstress}"
API_PORT="${WORDBRIDGE_STRESS_API_PORT:-18004}"
ORIGIN_PORT="${WORDBRIDGE_STRESS_ORIGIN_PORT:-13010}"
TTS_PORT="${WORDBRIDGE_STRESS_TTS_PORT:-18003}"
DOCKER_SUBNET="${WORDBRIDGE_STRESS_DOCKER_SUBNET:-172.32.0.0/16}"
TTS_CONTAINER="${PROJECT_NAME}-tts-load"
TTS_CACHE_VOLUME="${PROJECT_NAME}_tts_load_cache"
TTS_MODEL_VOLUME="${WORDBRIDGE_TTS_MODEL_VOLUME:-wordbridge-coach_tts_models}"
TTS_IMAGE="${PROJECT_NAME}-tts"
COMPOSE_CMD=(docker compose -p "$PROJECT_NAME" --profile speech)

if [[ ! "$PROJECT_NAME" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || [[ "$PROJECT_NAME" == "wordbridge-coach" ]]; then
    echo "Refusing unsafe stress project name: ${PROJECT_NAME}"
    exit 1
fi
if ! docker volume inspect "$TTS_MODEL_VOLUME" >/dev/null 2>&1; then
    echo "Missing Piper model volume: ${TTS_MODEL_VOLUME}"
    echo "Prepare the audio profile once before running the integrated stress test."
    exit 1
fi

export WORDBRIDGE_API_PORT="$API_PORT"
export WORDBRIDGE_FRONTEND_PORT="$ORIGIN_PORT"
export WORDBRIDGE_DOCKER_SUBNET="$DOCKER_SUBNET"
export ALLOWED_HOSTS="[\"http://127.0.0.1:${ORIGIN_PORT}\",\"http://localhost:${ORIGIN_PORT}\"]"
export CHAT_LLM_PROVIDER=mock
export CHAT_LLM_NETWORK_ENABLED=false
export WORDBRIDGE_OPENCODE_API_KEY_FILE=/dev/null

cleanup() {
    local exit_status=$?
    if [[ "$exit_status" -ne 0 ]]; then
        echo "Stress runner failed; disposable service logs follow." >&2
        "${COMPOSE_CMD[@]}" logs --tail=160 api db asr >&2 || true
        docker logs --tail=160 "$TTS_CONTAINER" >&2 || true
    fi
    docker rm -f "$TTS_CONTAINER" >/dev/null 2>&1 || true
    docker volume rm "$TTS_CACHE_VOLUME" >/dev/null 2>&1 || true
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
    return 1
}

echo "Resetting disposable all-module stress runtime: ${PROJECT_NAME}"
cleanup
docker compose -p "$PROJECT_NAME" --profile audio --profile speech build api tts
"${COMPOSE_CMD[@]}" up -d db asr

for _attempt in $(seq 1 60); do
    db_health="$(docker inspect -f '{{.State.Health.Status}}' "${PROJECT_NAME}-db-1" 2>/dev/null || true)"
    asr_health="$(docker inspect -f '{{.State.Health.Status}}' "${PROJECT_NAME}-asr-1" 2>/dev/null || true)"
    if [[ "$db_health" == "healthy" && "$asr_health" == "healthy" ]]; then
        break
    fi
    sleep 2
done
if [[ "${db_health:-}" != "healthy" || "${asr_health:-}" != "healthy" ]]; then
    echo "Database or ASR did not become healthy."
    "${COMPOSE_CMD[@]}" ps
    exit 1
fi

"${COMPOSE_CMD[@]}" run --rm --no-deps api alembic upgrade head
"${COMPOSE_CMD[@]}" up -d api
wait_for_http "http://127.0.0.1:${API_PORT}/health" "API"
"${COMPOSE_CMD[@]}" exec -T api python scripts/seed_data.py

docker volume create "$TTS_CACHE_VOLUME" >/dev/null
docker run -d --name "$TTS_CONTAINER" --cpus 4 --memory 1g \
    -p "127.0.0.1:${TTS_PORT}:8001" \
    -e AUDIO_CACHE_PATH=/audio \
    -e MODELS_PATH=/models \
    -e MAX_LOADED_VOICES=1 \
    -e CPU_THREADS=4 \
    -e OMP_NUM_THREADS=4 \
    -e OMP_WAIT_POLICY=PASSIVE \
    -v "${TTS_MODEL_VOLUME}:/models:ro" \
    -v "${TTS_CACHE_VOLUME}:/audio" \
    "$TTS_IMAGE" \
    uvicorn app.main:app --host 0.0.0.0 --port 8001 >/dev/null
wait_for_http "http://127.0.0.1:${TTS_PORT}/health" "TTS"

api/.venv/bin/python scripts/stress_all_modules.py \
    --api-url "http://127.0.0.1:${API_PORT}" \
    --ws-url "ws://127.0.0.1:${API_PORT}" \
    --origin "http://127.0.0.1:${ORIGIN_PORT}" \
    --tts-url "http://127.0.0.1:${TTS_PORT}" \
    "$@"
