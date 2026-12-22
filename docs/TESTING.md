# Testing (v2)

Data de referência: 2026-12-22

A suíte de testes do **WordBridge Coach v2** é **100% livre de Docker, PostgreSQL e Python**. Todos os testes automatizados rodam localmente em segundos e espelham exatamente o workflow de CI (`.github/workflows/quality.yml`).

## 1. Frontend (`frontend/`)

```powershell
Set-Location frontend
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

Cobertura atual (Vitest + Testing Library):
- `AssistantDock.test.tsx`: fluxo do dock do Adro Assistant e propostas
- `ReaderView.test.tsx`: leitura, análise lexical e sentence mining
- `StudyView.test.tsx`: loop de estudo FSRS-6 e feedback
- `ThemePopover.test.tsx`: alternância de paletas Editorial Calm
- `WbVisualCard.test.tsx`: renderização segura de blocos visuais `wb-visual`

> **Atenção:** execute `npm run build` antes de compilar `wb-server` em release para que `frontend/dist/` esteja atualizado ao ser embutido por `rust-embed`.

## 2. Rust Workspace (raiz do repositório)

```powershell
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo build --release -p wb-server
```

Cobertura atual por crate:
- **`wb-core`:**
  - Testes unitários de FSRS-6, avaliador determinístico, leitor/tokenização, política de seleção e parsers de conteúdo.
  - `crates/wb-core/tests/fsrs6_python_parity.rs`: executa **sempre** `fsrs6_matches_golden_reference_within_1e_3` (traços golden capturados do `fsrs==6.3.0`, tolerância `<= 1e-3`, 100% sem Python). O teste secundário `fsrs6_matches_python_fsrs_6_3_0_within_1e_3` faz skip limpo quando `api/.venv` não existe.
- **`wb-storage`:**
  - Migrations SQLite WAL + FTS5 (`lexicon_fts`), seeding idempotente, CRUD de perfis/exportação, fila de estudo, leituras/mining, assistente/propostas e backup online (`VACUUM INTO` + `PRAGMA integrity_check == ok`).
- **`wb-speech`:**
  - `crates/wb-speech/tests/speech_tests.rs`: cache determinístico de TTS, detecção de engines e métricas WER/CER.
- **`wb-server`:**
  - `crates/wb-server/tests/server_integration.rs`: integração HTTP end-to-end (`/health`, `/api/v1/today`, `/api/v1/progress`, `/api/v1/missions`, `/api/v1/profiles`, `/api/v1/study/*`, `/api/v1/readings/*`, `/api/v1/speech/*`, `/api/v1/assistant/*`), segurança fail-closed (`validate_bind_security` + Bearer token), OpenAPI 3.1 e servidor MCP (`/mcp` + JSON-RPC).

## 3. Verificação Smoke do Binário Release

```powershell
# 1. Diagnóstico de áudio offline
.\target\release\wordbridge.exe setup-audio --check --json

# 2. Exportação OpenAPI 3.1
.\target\release\wordbridge.exe export-openapi

# 3. Subir servidor em DB descartável e testar /health
.\target\release\wordbridge.exe serve --host 127.0.0.1 --port 3007 --db "$env:TEMP\wb-smoke.db" --data-dir .\data
# Em outro terminal:
Invoke-RestMethod http://127.0.0.1:3007/health

# 4. Backup online verificado
.\target\release\wordbridge.exe backup --db "$env:TEMP\wb-smoke.db" --output "$env:TEMP\wb-smoke-backup.db"
```

## 4. Pipeline de CI

`.github/workflows/quality.yml` executa em cada push (`main`, `v2-rust`, `develop`, `feature/**`, `chore/**`, `hotfix/**`) e PR:
1. Job **`frontend`**: `npm ci` → `lint` → `typecheck` → `test` → `build` → upload de `frontend/dist`.
2. Job **`rust`** (depende de `frontend`): download de `frontend/dist` → `cargo clippy --workspace --all-targets -- -D warnings` → `cargo test --workspace` → `cargo build --release -p wb-server`.
