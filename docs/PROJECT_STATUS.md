# Project Status

Data de referência: 2026-12-22 (Branch `v2-rust`)

## Resumo executivo

O **WordBridge Coach v2** está implementado e verificado como um **binário único Rust** (`target/release/wordbridge.exe`, ~9.94 MB) com persistência local em **SQLite WAL + FTS5**, agendador **FSRS-6** nativo, fala offline (Piper / Windows SAPI + `whisper.cpp`), **Adro AI Gateway**, servidor **MCP** nativo (stdio + `/mcp`) e interface **Editorial Calm** (React 18 + Vite 8 + Tailwind v4) embutida no executável.

O stack legado v1 (FastAPI, PostgreSQL, Alembic, Nginx, serviço TTS Python e Docker Compose) foi removido da branch `v2-rust` e permanece preservado na branch `main` como arquivo histórico.

## Estado verificado por camada

### 1. Domínio (`crates/wb-core`)
- **FSRS-6 nativo:** implementado em Rust com paridade numérica `< 1e-3` frente aos traços de referência `fsrs==6.3.0`, *interval fuzzing* (`±5%` para `>= 7d`) e simulador de carga diária (`80%–95%`).
- **Pedagogia SOTA v2.1:** teste adaptativo **IRT 2PL** (`placement.rs`, 24 probes A1–B2), catálogo contrastivo **PT-BR → EN** (`contrastive.rs`, 32 armadilhas L1), anotações de fala conectada (`connected_speech.rs`), **Quatro Pilares de Paul Nation** (`pedagogy.rs`), montagem de chunks (`evaluator.rs`) e extração de colocações no leitor (`reader.rs`).

### 2. Persistência (`crates/wb-storage`)
- **SQLite WAL + FTS5:** 18 tabelas (15 core v2.0 + migração aditiva `002_sota_pedagogy` com `placement_sessions`, `strand_logs` e `fluency_runs`) + `lexicon_fts`, `PRAGMA foreign_keys = ON`, `journal_mode = WAL`, `synchronous = NORMAL`, `busy_timeout = 5000`.
- **Fila & FSRS v2.1:** distratores semânticos por POS + banda CEFR, dispersão de lemas, fronteira familiar pós-placement, sprint de fluência, fila dinâmica de *shadowing* e colheita de erros (`harvest_error_card`).
- **Seeding idempotente e backup:** auto-seed automático a partir de `data/`, exportação JSON (`wordbridge-export-v2`) e backup online verificado (`VACUUM INTO` + `PRAGMA integrity_check == ok`).

### 3. Fala offline (`crates/wb-speech`)
- **TTS:** detecção automática de Piper ou Windows SAPI com cache determinístico em disco.
- **ASR:** integração local opcional com `whisper.cpp`, sem persistência de áudio bruto, com relatório de diagnóstico em `wordbridge setup-audio --check`.

### 4. Servidor, MCP e Adro AI Gateway (`crates/wb-server`)
- **CLI e HTTP v2.1:** subcomandos `serve`, `mcp`, `seed`, `backup`, `setup-audio`, `export-openapi`; API `/api/v1/*` (incluindo placement IRT, Four Strands, clínica contrastiva, sprint de fluência, colheita de erros, fila dinâmica de shadowing, fluência 4-3-2 e geração de histórias *i+1*), `/health`, `/api/v1/runtime/metrics` e SPA embutida via `rust-embed`.
- **Segurança fail-closed:** bind padrão `127.0.0.1:3007`; bind não-loopback exige `--auth-token` / `WORDBRIDGE_AUTH_TOKEN`.
- **MCP:** 14 ferramentas JSON-RPC 2.0 via `stdio` (`wordbridge mcp`, logs estritamente em `stderr`) e Streamable HTTP (`/mcp`), incluindo `get_four_strands_balance` e `generate_i_plus_1_story`.
- **Adro AI Gateway (nuvem):** defaults em nuvem configurados para **Antigravity `gemini-helium-low` (`effort=low`)** e **ChatGPT/Codex `gpt-6-luna` (`effort=low`)**, com failover entre provedores em nuvem e suporte opcional a APIs HTTPS, análise contrastiva PT-BR → EN, geração de histórias *i+1*, extração de `harvestable_errors`, blocos visuais (`wb-visual`) e aprovação humana explícita para propostas (`assistant_proposals`).

### 5. Frontend (`frontend/`)
- **Editorial Calm UI v2.1:** 5 superfícies (**Hoje** com Quatro Pilares + modal de Placement IRT, **Estudar** com 4 modos incluindo Chunks, Clínica PT→EN e Fluência 60s, **Leitor** com player sincronizado por frase, destaque de chunks e gerador *i+1*, **Falar / Conversar** com Shadowing dinâmico + fala conectada, Fluência 4-3-2 e Roleplay com colheita de erros em 1 clique, **Progresso** com Quatro Pilares e simulador de carga FSRS-6), gestão de perfis (`ProfileModal`), tema claro/escuro (`ThemePopover`) e **Adro Assistant Dock** (`AssistantDock` + `WbVisualCard`).

### 6. Operações e CI
- **Scripts Windows (`scripts/windows/`):** `Run-WordBridge.ps1` (com `-OpenBrowser`) e `Invoke-WordBridgeBackup.ps1` (retenção de 30 snapshots verificados, compatível com Restic/Litestream).
- **CI (`.github/workflows/quality.yml`):** pipeline de 2 jobs (`frontend` → artefato `frontend/dist` → `rust` com `clippy -D warnings`, `cargo test --workspace` e `cargo build --release -p wb-server`), 100% livre de Docker e Python.

## Baseline de verificação (2026-12-22)

- **Rust workspace:** `cargo test --workspace` verde (incluindo golden FSRS-6 sem Python) e `cargo clippy --workspace --all-targets -- -D warnings` limpo.
- **Frontend:** `npm run lint`, `npm run typecheck`, `npm test` (10/10 Vitest) e `npm run build` verdes.
- **Binário release:** `target/release/wordbridge.exe` (~9.94 MB) validado em testes live HTTP, MCP, CLI e navegador.

## Histórico preservado

- A documentação de evolução da v1 (Fases 1–14, calibração SM-2/FSRS sombra, catálogo `everyday-en-v3`) permanece registrada no histórico Git e na branch `main`.
