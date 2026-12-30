# AGENTS.md

Este repositório usa uma governança simples e única para o **WordBridge Coach v2** (binário único Rust + SQLite WAL/FTS5 + Frontend React/Vite embutido).

## Fonte de verdade

Os arquivos oficiais do projeto são:

- `AGENTS.md`: regras de trabalho e gates de validação no repositório
- `README.md`: visão geral e onboarding rápido (sem Docker)
- `docs/V2_CONTRACTS.md`: contrato autoritativo de schema SQLite, REST `/api/v1/*`, MCP e envelopes visuais
- `docs/ARCHITECTURE.md`: arquitetura v2 (Rust workspace, SQLite WAL/FTS5, MCP, Adro AI Gateway, fala offline)
- `docs/PROJECT_STATUS.md`: estado real verificado do produto em 2026-12-22
- `docs/ROADMAP.md`: prioridades ativas pós-v2
- `docs/DECISIONS.md`: ADRs e decisões arquiteturais registradas (mais recente no topo)
- `docs/TESTING.md`: estratégia, comandos e baseline de validação v2

> A versão v1 (FastAPI + PostgreSQL + Docker Compose) existe só no histórico do Git. Não reintroduza serviços Python ou Docker.

## Estrutura do Workspace

- `crates/wb-core`: domínio puro (FSRS-6, avaliação determinística, leitor/tokenização, política de estudo e pedagogia)
- `crates/wb-storage`: SQLite WAL (`rusqlite` bundled), 15 tabelas + FTS5 (`lexicon_fts`), migrations, seeding idempotente e backup online (`VACUUM INTO` + `integrity_check`)
- `crates/wb-speech`: TTS offline (Piper / Windows SAPI + cache determinístico) e ASR offline (`whisper.cpp` + WER/CER)
- `crates/wb-server`: binário único `wordbridge` (`serve`, `mcp`, `seed`, `backup`, `setup-audio`, `export-openapi`), HTTP `/api/v1/*`, SPA embutida via `rust-embed`, MCP stdio + Streamable HTTP `/mcp` e Adro AI Gateway
- `frontend/`: SPA React 18 + TypeScript + Vite + Tailwind v4 (Editorial Calm UI, 5 rotas: Hoje, Estudar, Leitor, Falar/Conversar, Progresso + Adro Assistant Dock)
- `data/`: pacotes de conteúdo versionados (léxico NGSL, frases cotidianas `everyday_en_v3`, leituras iniciais, missões)
- `scripts/windows/`: scripts nativos PowerShell (`Run-WordBridge.ps1`, `Invoke-WordBridgeBackup.ps1`)

## Skills do repositório

Ficam em `.agents/skills/<nome>/SKILL.md`. Codex e Antigravity as descobrem sozinhos; no Claude Code, abra o arquivo da skill que combinar com a tarefa:

- `wordbridge-change-workflow`: mudança comum de código
- `wordbridge-refactor-slice`: refatoração que preserva comportamento
- `wordbridge-runtime-triage`: subir ou diagnosticar o binário local
- `wordbridge-codex-readiness`: auditar instruções, skills e gates

## Workflow padrão

1. Ler o contexto mínimo necessário no código e nos docs oficiais (especialmente `docs/V2_CONTRACTS.md`).
2. Confirmar invariantes de segurança (bind loopback por padrão, fail-closed fora de loopback sem `WORDBRIDGE_AUTH_TOKEN`, logs apenas em `stderr` para manter `wordbridge mcp` 100% JSON-RPC em `stdout`, aprovações humanas explícitas no Adro Assistant).
3. Implementar mudanças pequenas, testáveis e reversíveis.
4. Rodar a validação proporcional ao escopo antes de concluir.
5. Atualizar a documentação oficial se comportamento, contratos, setup ou arquitetura mudarem.

## Regras de validação (Gates v2)

### Frontend (`frontend/`)
```powershell
Set-Location frontend
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```
> **Importante:** `cargo build --release -p wb-server` embute `frontend/dist/` no binário via `rust-embed`. Sempre execute `npm run build` antes de compilar o release do servidor quando houver alteração de UI.

### Rust (raiz do repositório)
```powershell
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo build --release -p wb-server
```

### Runtime & Operações locais
- Healthcheck: `GET http://127.0.0.1:3007/health`
- Backup online verificado: `.\scripts\windows\Invoke-WordBridgeBackup.ps1` ou `.\target\release\wordbridge.exe backup --output <caminho.db>`
- Diagnóstico de áudio offline: `.\target\release\wordbridge.exe setup-audio --check`

## Regras de higiene e segurança

- Nunca commite `.env`, segredos, bancos `.db`/`.sqlite`, `backups/`, `target/`, `node_modules/` ou modelos pesados (`asr_models/`, `tts_models/`).
- `cargo test --workspace` deve permanecer 100% determinístico e livre de dependências Python ou Docker.
- Não exponha o servidor fora de `127.0.0.1` sem `WORDBRIDGE_AUTH_TOKEN` (o binário falha fechado por design).
- Mantenha documentação e código sincronizados; não mantenha referências a arquivos legados removidos.
