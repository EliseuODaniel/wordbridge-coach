# Roadmap (v2)

Atualização mais recente: 2026-12-22 (Branch `v2-rust`)

## Concluído — Refatoração v2 (Single-Binary Rust + SQLite + Editorial Calm + MCP)

- [x] **Fase A — Contratos e Fundação:** `docs/V2_CONTRACTS.md`, workspace Rust (`wb-core`, `wb-storage`, `wb-speech`, `wb-server`) e schema SQLite WAL + FTS5 (15 tabelas).
- [x] **Fase B — Kernel, Storage e Fala Offline:** FSRS-6 nativo em Rust (paridade `< 1e-3` vs `fsrs==6.3.0`), seeding idempotente, backup online verificado (`VACUUM INTO`), TTS (Piper/SAPI + cache) e ASR (`whisper.cpp` + WER/CER).
- [x] **Fase C — Servidor, MCP, Adro AI Gateway e Frontend Editorial Calm:** HTTP `/api/v1/*`, SPA embutida (`rust-embed`), 12 ferramentas MCP (stdio + `/mcp`), Adro AI Gateway (`agy`/`codex`/API/`mock`) com propostas aprovadas pelo usuário, e 5 views + Assistant Dock em React 18 + Tailwind v4.
- [x] **Fase D — Limpeza v1, Ops Windows, CI e Documentação v2:** remoção do stack Docker/Python/Nginx da branch `v2-rust`, testes 100% livres de Python, `scripts/windows/Run-WordBridge.ps1` e `Invoke-WordBridgeBackup.ps1`, `.github/workflows/quality.yml` para v2 e atualização completa da documentação oficial.

## Próximas Prioridades (Pós-v2)

### P1 — Pedagógico e Calibração Real
- [ ] Coletar sessões reais de estudo para calibrar pesos FSRS-6 (`calibration_snapshots.recommended_w_json`) com recordação atrasada real.
- [ ] Expandir cobertura editorial validada além dos primeiros 500 ranks NGSL (faixas 1.500, 3.000 e 5.000) com revisão amostral e manifestos verificados.
- [ ] Avaliar modo de conversação oral mãos livres (VAD → ASR → Adro AI Gateway → TTS) com cancelamento/interrupção explícitos.

### P2 — Operação e Distribuição Local
- [ ] Automatizar download opcional de vozes Piper e modelo `whisper.cpp` via `wordbridge setup-audio` (hoje modo diagnóstico/check).
- [ ] Adicionar empacotamento de release (GitHub Releases / zip portátil com `wordbridge.exe`, `data/` e scripts Windows).
- [ ] Expandir testes E2E de navegador (Playwright contra `wordbridge.exe serve` em porta efêmera e DB temporário) como job opcional de regressão visual.

### P3 — Segurança para Uso Remoto (Somente se necessário)
- [ ] O uso suportado hoje é **loopback local** (`127.0.0.1`) ou rede privada protegida por `WORDBRIDGE_AUTH_TOKEN`. Exposição multi-usuário remota exigirá autenticação/autorização por perfil e TLS terminando em proxy reverso.
