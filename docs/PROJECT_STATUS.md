# Project Status

Data de referência: 2026-12-22 (Branch `v2-rust`)

## Resumo executivo

O **WordBridge Coach v2** está implementado e verificado como um **binário único Rust** (`target/release/wordbridge.exe`, ~9.94 MB) com persistência local em **SQLite WAL + FTS5**, agendador **FSRS-6** nativo, fala offline (Piper / Windows SAPI + `whisper.cpp`), **Adro AI Gateway**, servidor **MCP** nativo (stdio + `/mcp`) e interface **Editorial Calm** (React 18 + Vite 8 + Tailwind v4) embutida no executável.

O stack legado v1 (FastAPI, PostgreSQL, Alembic, Nginx, serviço TTS Python e Docker Compose) foi removido da branch `v2-rust` e permanece preservado na branch `main` como arquivo histórico.

## Estado verificado por camada

### 1. Domínio (`crates/wb-core`)
- **FSRS-6 nativo:** implementado em Rust com paridade numérica `< 1e-3` frente aos traços de referência `fsrs==6.3.0`, coberto por asserções golden 100% independentes de Python.
- **Avaliador e Leitor:** avaliação determinística de respostas/cloze, métricas de fala (WER/CER), tokenização de leituras, cobertura lexical e políticas de fila diária.

### 2. Persistência (`crates/wb-storage`)
- **SQLite WAL + FTS5:** 15 tabelas core + `lexicon_fts` (com triggers de sincronização), `PRAGMA foreign_keys = ON`, `journal_mode = WAL`, `synchronous = NORMAL`, `busy_timeout = 5000`.
- **Seeding idempotente:** auto-seed automático no boot quando o léxico está vazio, a partir de `data/` (léxico NGSL, frases cotidianas `everyday_en_v3`, leituras iniciais e missões).
- **Portabilidade e backup:** exportação JSON versionada (`wordbridge-export-v2`) e backup online verificado (`VACUUM INTO` + `PRAGMA integrity_check == ok`).

### 3. Fala offline (`crates/wb-speech`)
- **TTS:** detecção automática de Piper ou Windows SAPI com cache determinístico em disco.
- **ASR:** integração local opcional com `whisper.cpp`, sem persistência de áudio bruto, com relatório de diagnóstico em `wordbridge setup-audio --check`.

### 4. Servidor, MCP e Adro AI Gateway (`crates/wb-server`)
- **CLI e HTTP:** subcomandos `serve`, `mcp`, `seed`, `backup`, `setup-audio`, `export-openapi`; API `/api/v1/*`, `/health`, `/api/v1/runtime/metrics` e SPA embutida via `rust-embed`.
- **Segurança fail-closed:** bind padrão `127.0.0.1:3007`; bind não-loopback exige `--auth-token` / `WORDBRIDGE_AUTH_TOKEN`.
- **MCP:** 12 ferramentas JSON-RPC 2.0 via `stdio` (`wordbridge mcp`, logs estritamente em `stderr`) e Streamable HTTP (`/mcp`).
- **Adro AI Gateway:** autodetecção de `agy`, `codex`, APIs externas opcionais ou fallback `mock`, com suporte a blocos visuais (`wb-visual`) e aprovação humana explícita para propostas (`assistant_proposals`).

### 5. Frontend (`frontend/`)
- **Editorial Calm UI:** 5 superfícies (**Hoje**, **Estudar**, **Leitor**, **Falar / Conversar**, **Progresso**), gestão de perfis (`ProfileModal`), tema claro/escuro (`ThemePopover`) e **Adro Assistant Dock** (`AssistantDock` + `WbVisualCard`).

### 6. Operações e CI
- **Scripts Windows (`scripts/windows/`):** `Run-WordBridge.ps1` (com `-OpenBrowser`) e `Invoke-WordBridgeBackup.ps1` (retenção de 30 snapshots verificados, compatível com Restic/Litestream).
- **CI (`.github/workflows/quality.yml`):** pipeline de 2 jobs (`frontend` → artefato `frontend/dist` → `rust` com `clippy -D warnings`, `cargo test --workspace` e `cargo build --release -p wb-server`), 100% livre de Docker e Python.

## Baseline de verificação (2026-12-22)

- **Rust workspace:** `cargo test --workspace` verde (incluindo golden FSRS-6 sem Python) e `cargo clippy --workspace --all-targets -- -D warnings` limpo.
- **Frontend:** `npm run lint`, `npm run typecheck`, `npm test` (10/10 Vitest) e `npm run build` verdes.
- **Binário release:** `target/release/wordbridge.exe` (~9.94 MB) validado em testes live HTTP, MCP, CLI e navegador.

## Histórico preservado

- A documentação de evolução da v1 (Fases 1–14, calibração SM-2/FSRS sombra, catálogo `everyday-en-v3`) permanece registrada no histórico Git e na branch `main`.
