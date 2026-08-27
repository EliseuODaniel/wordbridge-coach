#!/usr/bin/env bash

set -euo pipefail

MODEL_DIRECTORY="${WORDBRIDGE_ASR_MODELS_PATH:-./asr_models}"
MODEL_PATH="${MODEL_DIRECTORY%/}/ggml-base.bin"
MODEL_URL="https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin"
MODEL_SHA256="60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe"

mkdir -p "$MODEL_DIRECTORY"

if [[ -f "$MODEL_PATH" ]]; then
    if printf '%s  %s\n' "$MODEL_SHA256" "$MODEL_PATH" | sha256sum --check --status; then
        echo "Whisper base multilingual já está instalado em $MODEL_PATH"
        exit 0
    fi
    echo "O modelo existente falhou na verificação: $MODEL_PATH" >&2
    echo "Mova esse arquivo para outro local e execute o setup novamente." >&2
    exit 1
fi

TEMP_MODEL="$(mktemp "${MODEL_DIRECTORY%/}/.ggml-base.bin.XXXXXX")"
cleanup() {
    rm -f "$TEMP_MODEL"
}
trap cleanup EXIT

echo "Baixando Whisper base multilingual (~148 MB)..."
curl --fail --location --retry 5 --retry-delay 3 --output "$TEMP_MODEL" "$MODEL_URL"
printf '%s  %s\n' "$MODEL_SHA256" "$TEMP_MODEL" | sha256sum --check --status
chmod 0644 "$TEMP_MODEL"
mv "$TEMP_MODEL" "$MODEL_PATH"
trap - EXIT

echo "Modelo verificado e instalado em $MODEL_PATH"
