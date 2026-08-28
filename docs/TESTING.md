# Testing

## E2E local isolado por padrão

O comando recomendado cria um projeto Compose próprio, usa portas `18001/13008`,
aplica migrações antes de iniciar a API e remove containers, redes e volumes mesmo
quando o Playwright falha ou recebe interrupção. Ele recusa explicitamente o nome
do projeto persistente `wordbridge-coach`:

```bash
./scripts/e2e_local.sh
./scripts/e2e_local.sh --skip-build -- tests/chat-coach.spec.ts --project=chromium
```

O fluxo seguro de banco vazio é `db → alembic one-shot → api → seed → frontend`.
Não execute `npm run test:ci` contra `localhost:3007` quando quiser isolamento do
banco pessoal; esse comando continua sendo apenas o runner Playwright de baixo nível.

## Insights e feedback do Chat

O contrato funcional forte cria perfis descartáveis e comprova que uma tentativa
na Prática atualiza frequência, desempenho recente, temas e progresso diário; no
Chat ele cobre o rascunho mais recente, as cinco dimensões, a resposta e a análise
do professor:

```bash
CHAT_LLM_PROVIDER=mock CHAT_LLM_NETWORK_ENABLED=false \
WORDBRIDGE_OPENCODE_API_KEY_FILE=/dev/null \
./scripts/e2e_local.sh -- tests/learning-feedback-contracts.spec.ts --workers=1
```

O estresse também deve usar um projeto Compose descartável. Com a API exposta em
`18002`, o comando padrão produz 40 tentativas, 4.000 leituras com concorrência
40, 20 WebSockets simultâneos e verifica o limite de 180 eventos/minuto:

```bash
api/.venv/bin/python scripts/stress_learning_feedback.py
api/.venv/bin/python scripts/stress_learning_feedback.py --cleanup-only
```

Baseline de 2026-08-28 no provider `mock`, nas duas repetições finais: 4.000/4.000
HTTP 200 em ambas, 332,39–347,37 req/s e p95 163,99–172,27 ms; 20/20 turnos
WebSocket completos em ambas, p95 2.239,22–2.248,30 ms, snapshot do texto enviado,
zero sockets ativos ao final e `RATE_LIMITED` no evento 181. Depois de aquecer o
thread pool, a API permaneceu em 154,0–154,3 MiB entre as duas rodadas e o
PostgreSQL terminou em 65,9 MiB. Esses números descrevem esta máquina e servem
para detectar regressões grosseiras, não como SLA portátil.

O Muse/OpenCode não recebe estresse. Uma prova opt-in com um rascunho e um turno
confirmou acesso HTTP 200, contrato estruturado, snapshot do texto enviado e o
fluxo completo em 68,3 s; o chat stream remoto consumiu 14,1 s e as duas avaliações
estruturadas observadas levaram em média 34,1 s, com máximo de 49,2 s. CI e carga
continuam no mock.

## Carga integrada dos quatro módulos

O runner seguro prepara um Compose descartável, reutiliza o volume de modelos
Piper somente para leitura e remove banco, perfis, cache, containers e redes ao
terminar. Ele cobre Prática, Escuta, TTS, Fala com Whisper real e Conversa em
`mock`; nunca aponta para `8000/3007`:

```bash
./scripts/stress_all_modules_local.sh
```

Para saturar especificamente a fila de Fala acima do pool padrão de conexões:

```bash
./scripts/stress_all_modules_local.sh \
  --study-users 1 --study-attempts 1 \
  --tts-unique-requests 1 --tts-hot-requests 1 --tts-concurrency 2 \
  --speech-requests 20 --chat-connections 1 --draft-updates 1
```

Baseline de 2026-08-28 nesta máquina: 480/480 operações de Prática/Escuta,
532/532 WAVs válidos, 8/8 avaliações Whisper e 12/12 WebSockets completos, sem
falha de heartbeat. A coalescência de cache entregou `1 MISS + 19 HIT` para uma
rajada da mesma frase, contra 20 sínteses antes da correção. Na saturação de Fala,
20/20 avaliações terminaram em 18,61 s; `/health` permaneceu em p95 10,96 ms e
máximo 36,49 ms. Antes de liberar a transação de leitura pré-ASR, a mesma carga
esgotava o pool e deixava `/health` sem resposta.

## Baseline integrado de 2026-08-28

- backend completo: `373 passed`
- frontend: `13` testes Vitest em `7` arquivos, lint, typecheck e build Vite aprovados
- supply chain: `npm audit` com `0 vulnerabilities` no frontend e no Playwright
- Compose padrão e perfis `audio`, `speech` e `ai`: configuração válida
- Alembic: `20260828000500 (head)` no banco principal e cadeia validada desde um schema vazio
- Playwright Chromium em Compose descartável contra `http://127.0.0.1:13008`:
  `41 passed`; teardown removeu 30 perfis e todos os containers, redes e volumes E2E

Essa rodada inclui o provider OpenCode real no turno do Chat Coach. O smoke final
observou streaming do Muse concluído em 12,5 s e análises estruturadas concluídas,
sem registrar texto, áudio, identificadores ou query strings. O tempo externo não
deve ser usado como expectativa determinística em CI; contratos internos continuam
cobertos por mocks. Sugestão inline é semântica opcional para uma frase já correta;
o E2E exige o contrato estável: persistência, resposta e `teacher_analysis`.

## Fala local (ASR + TTS)

Contratos determinísticos da borda de upload, transporte e comparação honesta:

```bash
cd api
PYTHONPATH=. .venv/bin/python -m pytest -q \
  tests/test_speech_assessment_service.py \
  tests/test_speech_endpoint.py
```

Validação de configuração e runtime opcional:

```bash
./scripts/setup_whisper_model.sh
docker compose --profile speech config --quiet
docker compose --profile speech up -d asr api
curl -fsS http://localhost:8000/api/v1/speech/capabilities
docker stats --no-stream wordbridge-coach-asr-1
```

O gate E2E usa `MediaRecorder` e respostas ASR simulados para provar consentimento,
replay e feedback sem depender do microfone ou da acústica da máquina de CI:

```bash
cd tests/e2e
CI=1 BASE_URL=http://127.0.0.1:3007 npx playwright test \
  tests/speaking-lab.spec.ts --project=chromium
```

Uma aceitação real deve usar uma gravação consentida ou áudio-modelo temporário,
confirmar `stored=false` e apagar a fixture depois. O resultado esperado é a
transcrição e o alinhamento; não use este gate como validação fonética humana.

## Núcleo pedagógico e scheduler sombra

Suíte focal:

```bash
cd api
PYTHONDONTWRITEBYTECODE=1 .venv/bin/python -m pytest -q \
  tests/test_card_schema.py \
  tests/test_competency_service.py \
  tests/test_content_quality_service.py \
  tests/test_fsrs_shadow_service.py \
  tests/test_card_submission_service.py \
  tests/test_card_spec4_service.py \
  tests/test_lingvist_payload_service.py \
  tests/test_vocabulary_progression.py
```

Validação focal do catálogo cotidiano e de sua ingestão:

```bash
cd api
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test \
  .venv/bin/python -m pytest -q \
  tests/test_everyday_content.py \
  tests/test_curated_content_seed_service.py \
  tests/test_content_quality_service.py \
  tests/test_vocabulary_progression.py
```

Validação focal da adaptação compartilhada, currículo e fala privada:

```bash
cd api
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test \
  .venv/bin/python -m pytest -q \
  tests/test_adaptive_learning_service.py \
  tests/test_frequency_curriculum_service.py \
  tests/test_competency_service.py \
  tests/test_speech_assessment_service.py \
  tests/test_speech_endpoint.py \
  tests/test_chat_text_service.py \
  tests/test_chat_profile_service.py \
  tests/test_vocabulary_progression.py
```

O seed idempotente carrega os 10.000 ranks e marca 16 tokens corrompidos/não
ingleses como inativos. Esse número é uma cobertura de lexicon; o gate editorial
continua medindo separadamente as palavras com frases entregáveis.

Regenerar o artefato é uma operação editorial opt-in que envia apenas os termos e candidatos textuais ao OpenCode. Ela requer o provider e o segredo já configurados no container, usa checkpoints e sobrescreve o catálogo versionado; portanto, revise o diff completo antes de aceitar uma nova versão:

```bash
docker compose exec -T api python -u scripts/generate_everyday_content.py \
  --batch-size 8 --concurrency 4 --target-count 500
docker compose exec -T api python scripts/seed_curated_content.py
```

O gerador mantém lock exclusivo por artefato, limita concorrência a quatro,
divide lotes que falham, recomeça do último checkpoint válido e só publica grupos
que passaram por autoria, edição e validação local. O alvo `500` significa cobrir
os ranks NGSL 1–500; itens legados fora da faixa são preservados e, por isso, o
total físico pode ser maior.

## Contrato OpenAPI e frontend

O schema OpenAPI versionado e os tipos consumidos pelo frontend devem mudar na
mesma revisão:

```bash
cd api
PYTHONPATH=. .venv/bin/python scripts/export_openapi.py --check
PYTHONPATH=. .venv/bin/python -m pytest -q tests/test_openapi_contract.py

cd ../frontend
npm run api:types:check
npm run check
```

Para regenerar deliberadamente depois de alterar um contrato:

```bash
cd api && PYTHONPATH=. .venv/bin/python scripts/export_openapi.py
cd ../frontend && npm run api:types
```

## Componentes, acessibilidade e regressão visual

```bash
cd frontend
npm test -- --run
npm run check

cd ../tests/e2e
CI=1 BASE_URL=http://127.0.0.1:3007 npx playwright test \
  tests/onboarding-visual.spec.ts --project=chromium
```

Os baselines representam os viewports CSS efetivos de `2560x1600 @ 175%`
(`1463x780`) e `3840x2160 @ 150%` (`2560x1320`). Atualizá-los exige inspeção
visual explícita; a execução normal nunca usa `--update-snapshots`.

Baseline validado para `everyday-en-v3` em 2026-08-28:

- catálogo: 524 palavras, 2.096 frases e cobertura completa dos ranks NGSL
  1–500, preservando 24 itens legados fora da faixa
- zero issues determinísticas, palavras/frases/moldes duplicados ou traduções
  vazias; distribuição A1–B1 em 13 domínios cotidianos
- endpoint instalado: 524 palavras e 2.116 frases entregáveis no conjunto dos
  packs; metas 100 e 500 reportadas como `ready`
- seed em banco descartável: primeira execução completa e execução seguinte com
  `0 frases / 0 cards`

Baseline validado para `everyday-en-v2` em 2026-08-24:

- catálogo: 68 palavras, 272 frases, zero issues determinísticas e zero pares de moldes com similaridade Jaccard maior ou igual a 0,72
- seed local: primeira execução criou 272 frases e 56 cards; segunda execução criou `0/0`; os 12 cards contemporâneos v1 completam um único scheduler card para cada uma das 68 palavras
- backend completo: `311 passed`
- frontend: lint e build passaram
- Playwright focal `lingvist-session.spec.ts`: `3 passed`, incluindo `sentence_id` no submit da variante exibida

Validação de migrations em banco descartável:

```bash
cd api
DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test \
  .venv/bin/alembic upgrade head
```

O downgrade da migration `20260814000100` é reversível. Um downgrade completo até a base continua bloqueado por uma migration histórica anterior, que tenta remover uma `UniqueConstraint` sem nome; essa dívida não foi introduzida pelo núcleo novo.

## Baseline final de 2026-08-14

- backend completo: `268 passed, 1 skipped`
- migration do schema vazio até `20260814000100 (head)`: OK
- frontend: lint, typecheck e build com Vite `8.2.1`: OK
- supply chain frontend: `npm ci` e `npm audit` com `0 vulnerabilities`
- smoke com migration, seed idempotente e primeiro card: OK
- `seed_data.py --reset` sobre banco descartável já populado: OK; dependências foram removidas na ordem das chaves estrangeiras e o currículo foi recriado com 112 cards
- E2E Chromium sobre a imagem final: `40 passed`

## Regressão de latência do Chat Coach

O fluxo WebSocket deve emitir `user_message_accepted` logo depois de persistir a mensagem e antes do primeiro `assistant_stream_token`; o evento carrega o mesmo `client_message_id` enviado pelo frontend. No modo OpenCode, atualizações do rascunho usam o Spark após 600 ms de inatividade. O cliente permite só uma avaliação em voo, retém apenas o rascunho mais recente e o autocomplete reutiliza o `draft_feedback` cacheado. Uma submissão cancela feedback de rascunho em voo e deve progredir sem esperar essa inferência; em paralelo ao streaming, o backend calcula e emite um snapshot do texto efetivamente enviado, inclusive quando o aluno envia antes dos 600 ms. A suíte focal é:

```bash
cd api
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test \
  .venv/bin/python -m pytest -q \
  tests/test_chat_draft_service.py \
  tests/test_chat_feedback_service.py \
  tests/test_chat_websocket_service.py \
  tests/test_chat_turn_service.py \
  tests/integration/test_chat_websocket_flow.py
```

O spec `tests/e2e/tests/chat-coach.spec.ts` deve aguardar explicitamente a bolha persistida do aluno, uma bolha não vazia do assistente e `teacher-analysis` na lateral. Apenas encontrar o texto digitado na página não prova entrega, pois o mesmo conteúdo também aparece no editor e no preview de feedback.

O contrato comportamental da conversa também é coberto por testes determinísticos: o prompt deve ordenar resposta substantiva antes de qualquer pergunta, permitir zero ou uma pergunta somente na frase final e manter correções linguísticas fora da resposta conversacional. O fallback mock responde diretamente a assuntos factuais conhecidos e declara seus limites nos demais, sem fingir conhecimento. Para validar essa fatia:

```bash
cd api
PYTHONPATH=. .venv/bin/python -m pytest -q \
  tests/test_chat_text_service.py \
  tests/test_chat_utilities.py \
  tests/test_chat_coach_mock_provider.py \
  tests/integration/test_chat_websocket_flow.py
```

Uma avaliação real do Muse deve usar assuntos de domínios diferentes e confirmar, por transcrição, conteúdo específico do tema antes da pergunta, no máximo um `?` e pergunta apenas no final. Essa verificação é intencionalmente manual e opt-in porque envia o texto dos cenários ao OpenCode.

O contrato OpenCode também simula uma primeira resposta estruturada `incomplete` e exige sucesso na segunda e última tentativa; não devem existir retries ilimitados nem retry de erros 4xx permanentes.

No smoke histórico do runtime `llama.cpp`, a primeira execução após o rebuild entregou o primeiro token em 3,82 s (limite de 5 s). Com os serviços aquecidos, uma mensagem digitada a 20 ms por tecla, seguida por 800 ms de pausa, produziu um único `draft_feedback`, primeiro token em 143 ms e `assistant_done` em 586 ms. Esses números não são baseline do OpenCode. O cenário anterior à correção acumulava aproximadamente 3 min 45 s de fila.

## Objetivo

Este arquivo registra o baseline de validação do projeto após a limpeza de governança.

## Backend

Local: `api/`

Comandos úteis:

```bash
cd api
TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test ./test-runner.sh --all
```

Quando a mudança for localizada:

```bash
cd api
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest path/to/test_file.py -q
```

Exemplos já validados:

```bash
cd api
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_vocabulary_progression.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_chat_draft_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_chat_feedback_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_chat_context_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_chat_delivery_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_chat_text_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_chat_rest_service.py -q
PYTHONPATH=. .venv/bin/python -m pytest tests/test_chat_conversation_service.py -q
PYTHONPATH=. .venv/bin/python -m pytest tests/test_chat_generation_service.py -q
PYTHONPATH=. .venv/bin/python -m pytest tests/test_opencode_provider.py tests/test_llm_factory_llamacpp_strict.py tests/test_config_runtime.py -q
PYTHONPATH=. .venv/bin/python -m pytest tests/test_chat_draft_state_service.py -q
PYTHONPATH=. .venv/bin/python -m pytest tests/test_chat_handler_service.py -q
PYTHONPATH=. .venv/bin/python -m pytest tests/test_chat_endpoint_adapter_service.py -q
PYTHONPATH=. .venv/bin/python -m pytest tests/test_chat_websocket_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_lingvist_payload_service.py -q
PYTHONPATH=. .venv/bin/python -m pytest tests/test_lingvist_autofill_service.py -q
PYTHONPATH=. .venv/bin/python -m pytest tests/test_card_next_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_answer_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_progress_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_response_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_submission_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_spec4_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_lingvist_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_selection_payload_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_selection_policy_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_selection_query_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_selection_fallback_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_selection_progress_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_chat_runtime_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_chat_turn_service.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_pedagogical_prompt_snapshots.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest -s -q tests/test_chat_feedback_service.py tests/test_chat_delivery_service.py tests/test_chat_text_service.py tests/test_chat_generation_service.py tests/test_llamacpp_provider_sse.py tests/test_lingvist_difficulty_service.py tests/integration/test_chat_websocket_flow.py
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest -s -q tests/test_chat_profile_service.py tests/test_chat_conversation_service.py tests/test_chat_feedback_service.py tests/test_chat_delivery_service.py tests/test_chat_text_service.py tests/test_chat_generation_service.py tests/test_chat_context_service.py tests/test_llamacpp_provider_sse.py tests/test_chat_coach_mock_provider.py tests/test_lingvist_difficulty_service.py tests/integration/test_chat_websocket_flow.py
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest -s -q tests/test_chat_profile_service.py tests/test_chat_conversation_service.py tests/test_chat_context_service.py tests/test_chat_text_service.py tests/test_chat_generation_service.py tests/test_chat_delivery_service.py tests/test_chat_endpoint_adapter_service.py tests/test_chat_turn_service.py tests/test_chat_utilities.py tests/integration/test_chat_websocket_flow.py
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest -s -q tests/test_chat_profile_service.py tests/test_chat_conversation_service.py tests/test_chat_delivery_service.py tests/test_chat_endpoint_adapter_service.py tests/test_chat_utilities.py tests/test_lingvist_payload_service.py tests/test_card_lingvist_service.py tests/test_card_spec4_service.py tests/integration/test_chat_websocket_flow.py tests/integration/test_spec4_card_selection.py
TMPDIR=/home/edann/projects/wordbridge-coach/.tmp_pytest PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest -s -q tests/test_chat_profile_service.py tests/test_chat_text_service.py tests/test_lingvist_difficulty_service.py tests/test_card_spec4_service.py tests/test_lingvist_payload_service.py tests/integration/test_chat_websocket_flow.py
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest -s -q tests/integration/test_chat_websocket_flow.py
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/integration/test_spec4_card_selection.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/integration/test_chat_websocket_flow.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/integration/test_themes_stats.py -q
PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_chat_utilities.py -q
```

Notas:

- o runner prefere automaticamente `api/.venv` quando ele existir
- para testes locais no host, suba o banco com `docker compose --profile test up -d db_test`
- `api/tests/conftest.py` aceita override por `TEST_DATABASE_URL`
- suites que compartilham o mesmo banco de teste devem rodar em serie; evitar paralelizar `pytest` nesse grupo

## Frontend

Fluxo suportado local:

```bash
./scripts/frontend_tooling.sh check
```

Comandos isolados:

```bash
./scripts/frontend_tooling.sh install
./scripts/frontend_tooling.sh lint
./scripts/frontend_tooling.sh typecheck
./scripts/frontend_tooling.sh build
```

Uso nativo de `npm` continua valido apenas quando install e execucao ficam no mesmo runtime.

Quando for necessário rodar o Vite manualmente, o proxy de desenvolvimento fica em `frontend/viteProxy.ts` e usa:

- `WORDBRIDGE_API_PROXY_TARGET`, default `http://localhost:8000`
- `WORDBRIDGE_TTS_PROXY_TARGET`, default `http://localhost:8001`

Local alternativo: `frontend/`

```bash
cd frontend
npm run typecheck
npm run lint
npm test
npm run build
```

## E2E

Local: `tests/e2e/`

Comandos úteis:

```bash
cd tests/e2e
npm test
PATH="$HOME/.local/bin:$PATH" CI=1 BASE_URL=http://127.0.0.1:3007 npx playwright test tests/lingvist-session.spec.ts --project=chromium
PATH="$HOME/.local/bin:$PATH" CI=1 BASE_URL=http://127.0.0.1:3007 npx playwright test tests/chat-coach.spec.ts tests/mode-switch.spec.ts --project=chromium
PATH="$HOME/.local/bin:$PATH" CI=1 BASE_URL=http://127.0.0.1:3007 npx playwright test tests/listening-lab.spec.ts tests/accessibility.spec.ts --project=chromium
```

Variações:

```bash
npm run test:ci
npm run test:smoke
npm run test:headed
npm run test:debug
npm run test:ui
```

Perfis criados pela suíte devem usar `e2eUsername()` e recebem o prefixo
reservado `E2E_`. O setup remove resíduos de execuções interrompidas e o teardown
apaga os perfis gerados na execução atual; usuários reais nunca entram nesse
filtro. Defina `API_URL` somente quando a API não puder ser derivada de `BASE_URL`.

Para validar no mesmo contrato Linux/Chromium usado na automação, um caminho reproduzível é:

```bash
docker run --rm --network host \
  -v /home/edann/projects/wordbridge-coach/tests/e2e:/app \
  -w /app node:20-bookworm \
  bash -lc "npm ci && npx playwright install --with-deps chromium && BASE_URL=http://127.0.0.1:3007 npm run test:ci"
```

Status da rodada 2026-04-21:

- os specs focais de `tests/e2e/tests/study-session.spec.ts` e `tests/e2e/tests/lingvist-session.spec.ts` foram atualizados para o novo `learning-context-panel` e para o seletor estável `lingvist-inline-input`
- a execução local desses specs foi concluída nesta thread com `Node v20.20.2` Linux no PATH local, stack `api/frontend` rebuildada e resultado `14 passed (53.1s)`

Status da rodada 2026-05-05:

- `tests/e2e/tests/chat-coach.spec.ts` cobre abertura do Chat Coach por `?mode=chat` e por card de perfil existente
- `tests/e2e/tests/mode-switch.spec.ts` cobre a troca Spec4 -> Lingvist -> Spec4 dentro do shell React, sem reload manual de página

Status da rodada 2026-08-24:

- a configuração local executa somente Chromium, em até quatro workers, alinhada ao contrato real do produto
- o spec legado de `StudySession` foi removido com a consolidação em Prática contextual
- `lingvist-session.spec.ts` cobre avanço automático pós-áudio e a pausa explícita da tela
- `chat-coach.spec.ts` prova que Muse atende conversa/correção e que Ox aparece somente para conversa
- suíte completa: `31 passed`

## Compose local

Para validar integração local:

```bash
./scripts/smoke_local.sh
```

Esse é o smoke recomendado para o stack padrão. Ele usa `wordbridge-smoke` como projeto Compose temporário, sobe `db/api/frontend`, aplica migrations, roda seed, valida `/health`, valida o frontend, cria um perfil via API e carrega a primeira atividade contextual. Por padrão ele usa portas e subnet próprios (`18000`, `13007`, `172.29.0.0/16`) para poder rodar mesmo quando a stack principal está ativa em `8000` e `3007`.

Fluxo manual equivalente:

```bash
docker compose up -d --build db api frontend
docker compose exec -T api alembic upgrade head
docker compose exec -T api python scripts/seed_data.py
curl -fsS http://localhost:8000/health
curl -fsS http://localhost:3007 >/dev/null
docker compose down --remove-orphans
```

O seed normal nunca cria identidade demonstrativa. Para um banco descartável de
demonstração, use explicitamente `python scripts/seed_data.py --with-demo-user`.
Endpoints de estudo sem `user_id` retornam `400`; não existe bootstrap implícito.

Portas e subnet do compose podem ser sobrescritos por:

- `WORDBRIDGE_API_PORT`
- `WORDBRIDGE_FRONTEND_PORT`
- `WORDBRIDGE_DOCKER_SUBNET`

Para validar o contrato OpenCode sem rede:

```bash
cd api
PYTHONPATH=. .venv/bin/python -m pytest -q tests/test_opencode_provider.py tests/test_llm_factory_llamacpp_strict.py tests/test_config_runtime.py
```

Para o smoke real, monte a chave como arquivo e use modo estrito. Não execute `docker compose config` com uma chave colocada diretamente em variável de ambiente; o caminho versionado usa bind mount para evitar esse vazamento:

```bash
WORDBRIDGE_OPENCODE_API_KEY_FILE=/caminho/absoluto/opencode.txt \
CHAT_LLM_PROVIDER=opencode CHAT_LLM_NETWORK_ENABLED=true CHAT_LLM_STRICT=true \
CHAT_OPENCODE_TIER=zen docker compose up -d --build db api frontend
```

Para validar Chat Coach completo com IA local legada:

```bash
CHAT_LLM_PROVIDER=llamacpp CHAT_LLM_STRICT=true \
docker compose --profile ai config --quiet
CHAT_LLM_PROVIDER=llamacpp CHAT_LLM_STRICT=true \
docker compose --profile ai up -d --build
docker compose --profile ai ps
```

O stack padrão usa `CHAT_LLM_PROVIDER=mock` para que o Chat Coach continue testável sem IA local. O perfil `ai` exige modelos GGUF em `llm_models/`, GPU NVIDIA/CUDA para os serviços `llama.cpp` configurados, `CHAT_LLM_PROVIDER=llamacpp` e portas livres para `8080`, `8081`, `8082` e `8010`. Se uma dessas precondições não estiver disponível, registre a limitação e valide pelo menos `CHAT_LLM_PROVIDER=llamacpp CHAT_LLM_STRICT=true docker compose --profile ai config --quiet`. Na estação usada em 2026-05-05, a porta `8080` estava ocupada por outro projeto, então o runtime completo do perfil não foi iniciado.
LLM e LanguageTool permanecem na rede interna. Valide seus healthchecks por
`docker compose exec` ou pelo comportamento da API, sem publicar portas auxiliares.

Para validar áudio local, o perfil `audio` usa Piper TTS e mantém modelos no volume `tts_models`:

```bash
docker compose --profile audio build tts
docker compose --profile audio run --rm --no-deps tts python -m unittest discover -s tests -v
docker compose --profile audio up -d tts frontend
docker run --rm wordbridge-coach-tts piper --help >/dev/null
curl -D - -o /tmp/wordbridge-audio.wav \
  'http://127.0.0.1:3007/api/tts/sentence/check?text=Practice%20makes%20progress.&lang=en'
file /tmp/wordbridge-audio.wav
```

Repita o mesmo `curl`: a primeira resposta deve informar `X-Cache: MISS` e a segunda,
`X-Cache: HIT`. O health expõe `available_languages` e `loaded_languages`; este último
deve respeitar `TTS_MAX_LOADED_VOICES` (default `1`).

O perfil `audio` não publica `8001`; o navegador chega ao TTS exclusivamente pelo
proxy do frontend. O health isolado pode ser validado com
`docker compose --profile audio exec -T tts curl -fsS http://localhost:8001/health`.

## Calibração pedagógica

Depois de uma sessão real, exporte os sinais atuais do usuário:

```bash
docker compose exec -T api python scripts/export_pedagogy_calibration.py --username demo
```

Esse export deve ser comparado com a experiência observada antes de ajustar limiares pedagógicos. O protocolo completo fica em `docs/CALIBRATION.md`.

Na calibração de 2026-05-05, o usuário `demo` sem retenção real exportava `retention_band=unknown` mas ainda recomendava aceleração. O limiar foi ajustado para exigir sinal de retenção antes de `ready_to_push`; com isso o export passou a `difficulty_signal=on_target`, `recommended_pace=balance` e `recommended_mode=spec4`.

## Backup e restore local

Antes de uso continuado ou mudanças destrutivas no banco local, gere um dump:

```bash
./scripts/db_backup.sh
```

Por padrão, o arquivo vai para `backups/wordbridge-YYYYMMDD-HHMMSS.dump`. Esse diretório é ignorado pelo Git.

Restore é destrutivo e exige confirmação explícita:

```bash
./scripts/db_restore.sh --yes backups/wordbridge-YYYYMMDD-HHMMSS.dump
```

Os scripts assumem o serviço Compose `db` ativo e usam `pg_dump`/`pg_restore` dentro do container Postgres.

## Configuração e secrets

O contrato versionado de ambiente fica em `.env.example`. Arquivos `.env` reais são locais, ignorados pelo Git e não devem guardar segredo commitado.

Contrato recomendado:

- local: `ENVIRONMENT=development`, `DEBUG=true`, `STRICT_CONFIG=false`
- staging/produção: `ENVIRONMENT=staging` ou `production`, `DEBUG=false`, `STRICT_CONFIG=true`, `SECRET_KEY` gerado fora do repositório

Validação focal:

```bash
cd api
TMPDIR=/home/edann/projects/wordbridge-coach/.tmp_pytest PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_config_runtime.py -q
```

## Avaliação do LLM local

O benchmark deve ser executado com o serviço `llm` saudável e o provider real disponível:

```bash
cd api
PYTHONPATH=. .venv/bin/python scripts/evaluate_local_llm_candidates.py \
  --runs 2 --summary-only --json-output /tmp/wordbridge-llm-eval.json
```

Cada linha informa latência, tokens por segundo, validade do contrato estruturado e checks pedagógicos do caso. O processo retorna código diferente de zero quando qualquer contrato ou check falha. Para comparar outro servidor sem alterar o principal, use `--base-url http://127.0.0.1:PORTA/v1`; preserve o relatório com `--json-output` e compare ao menos duas rodadas sob a mesma configuração. O protocolo e o baseline medido estão em `docs/LOCAL_LLM_SETUP.md`.

## CI

Existe um baseline inicial de quality gate em `.github/workflows/quality.yml` cobrindo:

- `frontend`: `npm ci`, `npm run lint`, `npm run typecheck`, `npm run build`
- `compose`: `docker compose config --quiet`
- `api`: descoberta pytest completa; todo novo teste passa a ser gate automaticamente
- `e2e-chromium`: Playwright Chromium cobrindo a suíte completa de `tests/e2e/tests/*.spec.ts` contra o stack padrão `db/api/frontend`, sem IA local e sem TTS obrigatório

## Regra prática

- mudanças de backend: rode `pytest` no escopo tocado
- mudanças de frontend: rode `./scripts/frontend_tooling.sh check`
- mudanças de fluxo crítico: rode `npm run test:ci` em `tests/e2e/`; use `npm run test:smoke` apenas quando a intenção for um check curto de sanidade
- mudanças amplas: valide também `docker compose`, `alembic upgrade head` e healthchecks
- mudanças em `docker-compose.yml`, `frontend/nginx.conf`, startup da API ou scripts de setup precisam validar o runtime padrão `db/api/frontend`, não só `docker compose config`
- o Postgres padrão não publica porta no host; `db_test` usa somente `127.0.0.1:5433`
- use `INSTALL_ARGOS=true` apenas para validar tradução offline por Argos; tradução por rede fica desligada por padrão
