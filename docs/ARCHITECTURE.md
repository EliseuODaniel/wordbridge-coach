# Architecture (v2)

Data de referência: 2026-12-22

## Visão geral

O **WordBridge Coach v2** é uma aplicação local-first de aprendizado de inglês compilada em um **único binário Rust** (`wordbridge.exe`, ~9.9 MB em release) com a interface React/Vite embutida em memória via `rust-embed` e persistência em um único arquivo **SQLite WAL + FTS5** (`%LOCALAPPDATA%\WordBridgeCoach\wordbridge.db` no Windows).

A arquitetura elimina Docker, PostgreSQL, Nginx, Alembic e Python do caminho de execução e CI (a geração v1 permanece preservada na branch `main` como arquivo histórico).

```mermaid
flowchart LR
    Browser["Browser (Editorial Calm SPA)"] -->|HTTP /api/v1/* & Static Assets| Server
    Agent["External AI Agent (agy / codex / Claude)"] -->|stdio or /mcp JSON-RPC 2.0| Server
    subgraph Binary["wordbridge.exe (Single Rust Binary)"]
        Server["wb-server (Axum + rust-embed + MCP)"]
        Core["wb-core (FSRS-6, Evaluator, Reader, Policy)"]
        Storage["wb-storage (SQLite WAL + FTS5 + Backup)"]
        Speech["wb-speech (Piper / SAPI TTS + whisper.cpp ASR)"]
        Gateway["Adro AI Gateway (Cloud: Gemini Helium Low / GPT-6-Luna Low / API)"]
        Server --> Core
        Server --> Storage
        Server --> Speech
        Server --> Gateway
    end
    Storage --> DB[("wordbridge.db (SQLite WAL)")]
    Speech --> AudioCache[("TTS Cache & Local Models")]
```

## Workspace Rust (`crates/`)

### 1. `wb-core` (Domínio puro, sem I/O)
- **`fsrs.rs`:** implementação nativa do algoritmo **FSRS-6** (`FsrsScheduler`, `FsrsCardState`, `Rating`), validada com tolerância `<= 1e-3` contra traços de referência do `fsrs==6.3.0`, além de *interval fuzzing* determinístico (`±5%` para `>= 7d`) e simulador de carga (`simulate_workload_curve`).
- **`placement.rs`:** teste diagnóstico adaptativo **IRT 2PL** (banco de 24 itens A1–B2, estimador Bayesiano EAP, seleção por máxima informação de Fisher).
- **`contrastive.rs` e `connected_speech.rs`:** catálogo contrastivo **PT-BR → EN** (32 armadilhas L1 em 5 categorias), detecção de interferência em respostas e *roleplay* (`detect_l1_traps_in_utterance`), e anotações de fala conectada (*linking*, formas fracas, reduções, `-ed`).
- **`evaluator.rs`:** avaliação determinística de respostas/cloze/montagem de chunks (`build_chunk_tiles`, `evaluate_chunk_assembly`), restrições, dicas progressivas, *storyboard* e detecção L1 (`l1_trap`).
- **`reader.rs`:** tokenização de textos em inglês, análise de cobertura lexical (`known_ratio`), detecção de colocações/phrasal verbs (`chunks`) e suporte a *sentence mining*.
- **`policy.rs` e `pedagogy.rs`:** equilíbrio dos **Quatro Pilares de Paul Nation** (`compute_four_strands_balance`), política fail-closed de ferramentas MCP, validação `wb-visual` e supervisor Socrático.
- **`content.rs`:** parsers e validadores dos pacotes de conteúdo versionados em `data/`.

### 2. `wb-storage` (SQLite WAL + FTS5)
- Empacota `rusqlite` com SQLite embutido (`bundled`), aplicando em toda conexão:
  - `PRAGMA foreign_keys = ON;`
  - `PRAGMA journal_mode = WAL;`
  - `PRAGMA synchronous = NORMAL;`
  - `PRAGMA busy_timeout = 5000;`
- **18 tabelas** (15 core v2.0 + 3 tabelas aditivas v2.1 em `002_sota_pedagogy`: `placement_sessions`, `strand_logs`, `fluency_runs`) + tabela virtual **`lexicon_fts`** (FTS5 `unicode61 remove_diacritics 2` sincronizada via triggers). Contrato completo em [`docs/V2_CONTRACTS.md`](V2_CONTRACTS.md).
- **Seeding idempotente (`seed.rs`):** carrega automaticamente o léxico, frases cotidianas (`everyday_en_v3`), leituras iniciais e missões quando o banco inicia vazio.
- **Backup online verificado (`db.rs`):** executa `VACUUM INTO` seguido de `PRAGMA integrity_check == ok` sem derrubar o servidor.

### 3. `wb-speech` (Fala offline)
- **TTS (`tts.rs` + `cache.rs`):** detecta automaticamente **Piper** local ou **Windows SAPI** nativo, com cache em disco determinístico (hits/misses rastreados em métricas).
- **ASR (`asr.rs`):** integração local com `whisper.cpp` (quando modelo/binário presente em `asr_models/` ou `%LOCALAPPDATA%\WordBridgeCoach`) para transcrição local e cálculo determinístico de clareza reconhecida (WER/CER) sem persistência de áudio bruto.
- **Setup (`setup.rs`):** `wordbridge setup-audio --check [--json]` reporta o estado de cada engine sem exigir internet.

### 4. `wb-server` (HTTP, SPA, MCP e Adro AI Gateway)
- **CLI única (`main.rs`):**
  - `wordbridge serve [--host 127.0.0.1] [--port 3007] [--db ...] [--data-dir ...] [--auth-token ...]`
  - `wordbridge mcp [--db ...] [--data-dir ...]` (logs estritamente em `stderr`; `stdout` reservado para JSON-RPC 2.0)
  - `wordbridge seed [--db ...] [--data-dir ...]`
  - `wordbridge backup [--db ...] --output <arquivo.db>`
  - `wordbridge setup-audio [--check] [--json]`
  - `wordbridge export-openapi [--check] [--output <spec.json>]`
- **Segurança fail-closed:** bind padrão em `127.0.0.1`. Qualquer tentativa de bind fora de loopback sem `--auth-token` / `WORDBRIDGE_AUTH_TOKEN` aborta antes de abrir sockets ou banco.
- **SPA embutida (`assets.rs`):** serve `frontend/dist/` diretamente do executável com fallback de rota para `index.html`.
- **MCP nativo (`mcp/mod.rs`):** expõe 14 ferramentas via `stdio` e Streamable HTTP (`/mcp`):
  - Leitura: `get_learner_snapshot`, `get_due_queue`, `get_weak_words`, `get_skill_graph`, `search_lexicon_fts`, `get_calibration_report`, `list_missions`, `get_four_strands_balance`
  - Ações/Propostas: `build_custom_session`, `create_study_mission`, `import_reading_text`, `generate_i_plus_1_story`, `mine_sentence_card`, `propose_sentence_variants`
- **Adro AI Gateway (`ai_gateway/mod.rs`):** camada unificada de assistência pedagógica em nuvem com defaults **Antigravity `gemini-helium-low` (`effort=low`)** e **ChatGPT/Codex `gpt-6-luna` (`effort=low`)**, failover nuvem-para-nuvem e suporte opcional a APIs HTTPS (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `OPENCODE_API_KEY`). Inclui análise contrastiva PT-BR → EN, geração de histórias personalizadas *i+1* (`generate_i_plus_1_story`), extração de `harvestable_errors` em turnos de *roleplay*, blocos visuais (`wb-visual`) e fluxo de propostas (`assistant_proposals`) com aprovação explícita do usuário.

## Frontend (`frontend/`)

- **Stack:** React 18, TypeScript, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide Icons, Vitest + Testing Library.
- **Design System (Editorial Calm):** paletas claro/escuro de baixa fadiga, tipografia otimizada para leitura e estudo, 5 views principais (`TodayView`, `StudyView`, `ReaderView`, `SpeakConverseView`, `ProgressView`), gestão de perfil (`ProfileModal`) e **Adro Assistant Dock** (`AssistantDock` + `WbVisualCard`).
- **Desenvolvimento:** `npm run dev` usa `viteProxy.ts` apontando para o servidor Rust em `http://127.0.0.1:3007`; em produção, o bundle `frontend/dist/` é embutido no binário `wordbridge.exe`.

## Operação no Windows (`scripts/windows/`)

- `Run-WordBridge.ps1`: inicia `target\release\wordbridge.exe serve` usando `%LOCALAPPDATA%\WordBridgeCoach\wordbridge.db`, com opção `-OpenBrowser`.
- `Invoke-WordBridgeBackup.ps1`: executa `wordbridge.exe backup` com verificação de integridade, retém os últimos 30 snapshots em `%LOCALAPPDATA%\WordBridgeCoach\backups` e gera arquivos SQLite autônomos compatíveis com Restic, Litestream ou Agendador de Tarefas do Windows.
