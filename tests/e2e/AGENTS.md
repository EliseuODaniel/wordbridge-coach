# E2E AGENTS.md

Instruções específicas para testes Playwright.

## Escopo

Aplica-se a tudo dentro de `tests/e2e/`.

## Objetivo

- cobrir fluxos críticos reais, não reproduzir toda a lógica unitária do app
- manter specs curtas, legíveis e com foco em regressão de produto

## Regras de mudança

- prefira um teste por fluxo observável
- evite cenários frágeis dependentes de timing quando houver alternativa
- gere nomes de perfil com `e2eUsername()`; setup e teardown removem apenas o
  prefixo reservado `E2E_`, sem tocar em perfis reais
- não commite relatórios ou artefatos de debug

## Validação padrão

```bash
cd tests/e2e
npm test
```
