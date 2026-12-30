# Codex Setup

Data de referência: 2026-12-29

## Objetivo

Este arquivo descreve o setup recomendado para usar Codex neste repositório com governança consistente, skills úteis e documentação alinhada.

## Fonte de verdade

Antes de trabalhar no código, leia:

1. `AGENTS.md`
2. `frontend/AGENTS.md` ou `tests/e2e/AGENTS.md` quando a mudança estiver nessas áreas
3. `docs/PROJECT_STATUS.md`
4. `docs/ARCHITECTURE.md`
5. `docs/TESTING.md`

## Skills repo-locais

Skills disponíveis no repositório:

- `wordbridge-change-workflow`
- `wordbridge-refactor-slice`
- `wordbridge-runtime-triage`
- `wordbridge-codex-readiness`

Use skills para tarefas repetitivas. Não use skills como substituto de arquitetura ou de documentação oficial.

Uso recomendado:

- `wordbridge-change-workflow`: para implementar, validar, documentar e publicar uma mudança comum
- `wordbridge-refactor-slice`: para refatorações pequenas nos crates Rust ou no frontend que preservam comportamento
- `wordbridge-runtime-triage`: para subir ou diagnosticar o binário local: porta, banco, interface embutida, MCP e áudio
- `wordbridge-codex-readiness`: para auditar governança, skills, documentação, gates e setup do Codex

## MCP recomendado

O repositório não commita configuração local de MCP porque isso pertence ao ambiente do agente.

Setup recomendado para documentação oficial da OpenAI:

```bash
codex mcp add openaiDeveloperDocs --url https://developers.openai.com/mcp
```

Uso recomendado:

- consultar práticas oficiais atuais de Codex, skills, `AGENTS.md` e modelos
- tirar dúvidas sobre APIs e docs oficiais da OpenAI

Se o ambiente usar MCPs adicionais no futuro, documente aqui:

- qual problema resolvem
- como instalar
- em que momento entram no fluxo

## Validação padrão

Os comandos ficam em um só lugar: a seção "Regras de validação (Gates v2)" do `AGENTS.md`.

## Regras práticas

- prefira mudanças pequenas e verificáveis
- preserve comportamento antes de reorganizar estrutura
- mantenha docs e código alinhados
- use os `AGENTS.md` locais quando a mudança entrar em frontend ou E2E
- não deixe ações de UI falharem sem feedback visível; console é diagnóstico, não UX
- ao mudar a inicialização do servidor, gere o binário e confira `/health`
