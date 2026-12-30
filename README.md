# WordBridge Coach v2

Aplicação local-first de aprendizado de inglês empacotada em um **único binário Rust** (`wordbridge.exe`), sem Docker, sem PostgreSQL e sem runtime Python.

## Destaques da v2

- **Binário único (~10 MB):** HTTP API (`/api/v1/*`), SPA React embutida (`rust-embed`) e servidor MCP nativo em um único executável.
- **SQLite WAL + FTS5:** 15 tabelas locais com `PRAGMA journal_mode=WAL`, busca full-text (`lexicon_fts`), auto-seeding idempotente e backup online verificado (`VACUUM INTO` + `PRAGMA integrity_check`).
- **Kernel FSRS-6 nativo em Rust:** paridade numérica `< 1e-3` validada contra referência `fsrs==6.3.0`.
- **Editorial Calm UI:** 5 superfícies limpas (**Hoje**, **Estudar**, **Leitor**, **Falar / Conversar**, **Progresso**) + **Adro Assistant Dock** com cartões visuais (`wb-visual`) e propostas com aprovação humana explícita.
- **Fala offline:** TTS via Piper / Windows SAPI com cache em disco e ASR local via `whisper.cpp` com WER/CER determinístico.
- **Adro AI Gateway (nuvem) + MCP:** usa modelos em nuvem por padrão — **Antigravity (`agy.EXE`) com `gemini-helium-low` (`effort=low`)** e **ChatGPT/Codex (`codex.exe`) com `gpt-6-luna` (`effort=low`)** (com failover entre provedores em nuvem e suporte opcional a chaves de API), além de expor 14 ferramentas MCP via `stdio` e Streamable HTTP (`/mcp`).

## Build e execução rápida (Windows, sem Docker)

Pré-requisitos: **Node.js 20+** e **Rust toolchain (`cargo`)**.

```powershell
# 1. Compilar o frontend (embutido no binário Rust)
Set-Location frontend
npm ci
npm run build
Set-Location ..

# 2. Compilar o binário único de release
cargo build --release -p wb-server

# 3. Iniciar localmente (porta 3007, dados em %LOCALAPPDATA%\WordBridgeCoach)
.\scripts\windows\Run-WordBridge.ps1 -OpenBrowser
```

Acesse: `http://127.0.0.1:3007` (healthcheck em `http://127.0.0.1:3007/health`).

> Para customizar variáveis opcionais (como provider de IA ou token para bind não-loopback), copie `.env.example` para `.env`. Por padrão nenhuma variável é obrigatória.

## Conectar Adro Assistant / `agy` / `codex` / MCP

O **Adro AI Gateway** utiliza por padrão os modelos em nuvem **Antigravity (`gemini-helium-low`, `effort=low`)** e **ChatGPT/Codex (`gpt-6-luna`, `effort=low`)**, além de aceitar chaves de API diretas (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `OPENCODE_API_KEY`).

Para conectar agentes externos (Antigravity, Codex, Claude Code, Orca) ao **servidor MCP** do WordBridge:

- **Via stdio (recomendado para clientes MCP locais):**
  ```json
  {
    "mcpServers": {
      "wordbridge-coach": {
        "command": "C:\\Dev\\projects\\wordbridge-coach\\target\\release\\wordbridge.exe",
        "args": ["mcp"]
      }
    }
  }
  ```
- **Via Streamable HTTP (enquanto `wordbridge serve` estiver rodando):**
  `http://127.0.0.1:3007/mcp`

## Áudio offline opcional (`setup-audio`) e Backup

```powershell
# Inspecionar disponibilidade de Piper, whisper.cpp e Windows SAPI
.\target\release\wordbridge.exe setup-audio --check

# Criar backup online verificado (retém os últimos 30 snapshots)
.\scripts\windows\Invoke-WordBridgeBackup.ps1
```

## Documentação oficial

- [`AGENTS.md`](AGENTS.md) — governança do repositório e comandos de validação
- [`docs/V2_CONTRACTS.md`](docs/V2_CONTRACTS.md) — contratos de schema SQLite, REST e MCP
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — arquitetura v2 detalhada
- [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md) — estado real verificado (2026-12-22)
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — prioridades e próximos passos
- [`docs/DECISIONS.md`](docs/DECISIONS.md) — registro de decisões arquiteturais (ADRs)
- [`docs/TESTING.md`](docs/TESTING.md) — estratégia de testes e baseline v2
