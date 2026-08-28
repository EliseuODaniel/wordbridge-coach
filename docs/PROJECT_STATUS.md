# Project Status

Data de referência: 2026-08-28

## Resumo executivo

Na continuidade de 2026-08-28, os riscos operacionais restantes ganharam
barreiras executáveis. O WebSocket do Chat valida `Origin` de navegador, limita
mensagens, fila e eventos; o Nginx não injeta mais CORS curinga. Quando o provider
é cloud, a conversa só é montada depois de consentimento versionado que distingue
texto enviado de áudio/arquivos que permanecem locais. Exposição remota continua
fora do contrato até existir autenticação e autorização por perfil.

O E2E local agora roda em projeto Compose e banco descartáveis. Uma aceitação desde
volume vazio encontrou e corrigiu a ordem de boot: migrações precisam anteceder o
startup da API, pois o lifespan sincroniza catálogos em tabelas já migradas. A prova
integral concluiu `41 passed`, removeu os 30 perfis gerados durante a suíte e depois
eliminou containers, redes e volumes; o banco principal permaneceu apenas com
`eliseu`.

O aluno pode exportar pela tela de perfis um JSON versionado com progresso,
placement, observações e conversas; credenciais são excluídas e a resposta usa
`Cache-Control: no-store`. O catálogo de 524 palavras ganhou manifesto com SHA-256,
contagens, cobertura NGSL 1–500, proveniência do Muse e licença. O coordenador de
transporte do Chat foi extraído como reducer puro e passou a ter testes explícitos
de turno, reconexão, falha e troca de conversa.

Na rodada de 2026-08-28, a arquitetura pedagógica ganhou quatro contratos que
antes existiam apenas como intenção. O onboarding agora registra um diagnóstico
multimodal provisório (autoavaliação combinada com evidência objetiva existente),
e a API expõe um grafo versionado de 18 competências e 16 pré-requisitos. A faixa
CEFR continua instrucional, nunca certificadora. Um relatório local de calibração
mede Brier score, recordação atrasada, dependência de apoio e sobreposição
cross-modal, mas retorna `insufficient_data` até atingir mínimos explícitos.

O produto passa a ter quatro modos de topo: **Prática**, **Escuta**, **Fala** e
**Conversa**. Escuta é áudio-primeiro: a resposta só é liberada depois de ao menos
uma reprodução, o texto fica oculto até o acerto e a observação atualiza somente a
dimensão auditiva. O Chat ganhou missões versionadas de interação e mediação com
papéis, cenário, descritor `can-do` e três critérios observáveis; a adaptação
longitudinal pode mudar o apoio, mas não troca silenciosamente a missão escolhida.

A lista de frequência inglesa agora compõe os 2.809 lemas oficiais do NGSL 1.2
com um suplemento OpenSubtitles limpo até 10.000 ranks; origem, versão e licença
ficam persistidas por rank. O catálogo editorial `everyday-en-v3` é retomável e
cobre integralmente os ranks NGSL 1–500, preservando ainda 24 itens legados fora
da faixa: são 524 palavras e 2.096 frases validadas, todas com tradução pt-BR. A
expansão usa autoria e edição Muse, checkpoints atômicos e validação local; a LLM
nunca entra na sessão do aluno.

O runtime agora expõe somente métricas agregadas em memória — rota/status,
média/máximo, percentis aproximados p50/p95, chamadas externas por operação e
WebSockets ativos — sem IDs, query strings, prompts, respostas, áudio ou texto do
aluno. A fronteira WebSocket valida eventos em runtime; o contrato OpenAPI gera os
tipos TypeScript e gates recusam drift. Vitest cobre serviços e primitivos de UI;
Playwright cobre axe, áudio-primeiro, responsividade e snapshots dos dois viewports
reais. O ASR declara no contrato e na UI que não mede fonemas ou pronúncia.

Por fim, foi removida a origem dos perfis demonstrativos recorrentes: endpoints de
card exigem `user_id` e nunca criam `demo`; `seed_data.py` só cria esse perfil com
`--with-demo-user`. O banco principal permanece com um único perfil real.

A validação integrada final executou `358` testes backend, `10` testes Vitest,
lint, typecheck e build do frontend, auditorias npm sem vulnerabilidades e os
`41` cenários Playwright Chromium contra a imagem final. A rodada E2E também
expôs e fechou uma corrida no onboarding: estatísticas carregadas em segundo
plano não podem mais sobrescrever um perfil criado enquanto a carga estava em
voo. O teardown removeu os 30 perfis `E2E_` e o banco terminou somente com
`eliseu`; Compose padrão e perfis opcionais validaram, e Alembic está em
`20260828000500 (head)`.

O seed limpo em banco descartável criou todo o curso na primeira execução e a
seguinte produziu `0 frases / 0 cards`. Essa aceitação encontrou e corrigiu uma
dependência de ordem entre packs: palavras-alvo agora são materializadas antes de
qualquer frase, além de eliminar consultas repetidas por item. No banco principal,
o endpoint de capacidades confirma 524 palavras entregáveis, 2.116 frases totais
e cobertura `ready` para as metas 100 e 500.

Em 2026-08-24, Revisão guiada e Cloze deixaram de competir como modos de topo: ambos eram recuperação da mesma palavra em uma frase e usavam o mesmo scheduler. O frontend agora oferece uma única **Prática contextual** com input inline, pistas progressivas e fases automáticas `Aprendendo`, `Reaprendendo`, `Revisando` e `Consolidando`. A seleção adaptativa é explícita no endpoint, não depende mais do `User.mode`; traduções, áudio e pistas são registrados como suporte, e acertos apoiados não contam como recuperação independente. A pista visual segue a hierarquia do Lingvist: informação gramatical e um bloco de tradução ficam imediatamente abaixo da frase. Em `Aprendendo`/`Reaprendendo`, a tradução da palavra e da frase vem aberta e já conta como apoio; em `Revisando`/`Consolidando`, começa recolhida e só entra na telemetria quando exposta. Após um acerto, uma barra contínua mostra o tempo restante e a próxima frase entra automaticamente três segundos depois do fim ou do salto do áudio; o aluno pode pausar, retomar ou avançar imediatamente para explorar os detalhes da tela. URLs antigas continuam abrindo a experiência nova por compatibilidade.

O currículo inicial deixou de depender dos poucos moldes legados repetidos. O artefato `everyday-en-v3` cobre os primeiros 500 ranks NGSL e preserva 24 itens legados adicionais, com quatro frases contemporâneas e cotidianas por item (2.096 no total), tradução pt-BR, domínio e faixa instrucional. Separadamente, a lista licenciada de frequência é carregada e validada de forma idempotente: há 10.000 ranks e 9.984 tokens ingleses utilizáveis, incluindo as metas de 3.000 e 5.000. Isso ainda não equivale a 5.000 palavras ensináveis: somente a primeira faixa de 500 está editorialmente coberta. A UI e a API distinguem meta, cobertura local, recuperação independente e retenção para não apresentar a preferência de 5.000 como aprendizado concluído. O Muse Spark 1.2 fez uma passagem de autoria e outra de edição; validadores locais exigem cobertura exata, uma ocorrência da resposta, 5–16 palavras, tradução, pontuação e moldes não repetidos. A LLM participa somente desse workflow editorial opt-in: a sessão lê o catálogo local versionado e continua sem latência ou dependência remota.

O onboarding agora consulta `GET /api/v1/course-capabilities`: somente idiomas com conteúdo local entregável podem criar ou receber perfis, e cada meta mostra quantos itens da faixa já possuem exercícios. Francês permanece configurado no banco, mas não é anunciado como curso enquanto não houver conteúdo aprovado. Tradução por rede ficou desligada por padrão. O Compose publica apenas frontend/API em `127.0.0.1`; Postgres, TTS, ASR, LLM e LanguageTool permanecem internos.

Em 2026-08-28, o conteúdo legado também passou a ser projetado para um catálogo
lexical normalizado: 73 entradas/sentidos, 188 formas e 219 vínculos de `Word`
foram criados de modo idempotente no banco local. Evidência de produção escrita e
fala é acumulada separadamente por sentido; não existe transferência automática
entre ler, escrever, ouvir e falar. Os eventos objetivos usam
`pedagogy-event-v2`, informam a origem da evidência e os JSONs persistidos do Chat
carregam `student-profile-v2`/`lesson-frame-v2`. As 7 observações históricas e os
30 JSONs de conversa/snapshot foram migrados transacionalmente, preservando o
único perfil real.

A validação intermediária dessa fronteira em 2026-08-28 executou a suíte backend
com `331 passed`, `frontend_tooling.sh check`, configuração Compose padrão e com
perfis, runtime recriado e `user-profile.spec.ts` integral (`10 passed`). A
validação integrada mais recente está registrada no início deste documento.

O hardening pós-Fase 11 também fechou os riscos residuais encontrados na auditoria técnica: sessões cancelam requests, timers e áudio obsoletos; o backend é fonte de verdade da correção; o Chat Coach isola eventos por conversa e confirma persistência antes de limpar o editor; e gráficos limitam escalas e valores não finitos. Insights passam a atualizar após cada tentativa e o histórico recente identifica a palavra real. Endpoints com SQLAlchemy síncrono rodam fora do event loop, e o Chat libera a conexão PostgreSQL antes de aguardar a LLM; o estresse descartável validou 4.000 leituras e 20 WebSockets simultâneos sem erros. O stack sem credencial continua em `mock`; o provider real recomendado é OpenCode Muse Spark 1.2 Contributor Free, opt-in e sem GPU. O seletor de modelo agora é funcional no OpenCode: Muse atende conversa e todas as análises laterais, enquanto Ox Alpha Free aparece apenas como alternativa rápida de conversa. Salvar a preferência reconecta o WebSocket atual. O payload remoto permanece textual, sem ferramentas ou arquivos; `llama.cpp` continua no perfil `ai` como alternativa local legada.

O áudio local permanece privado e baseado em Piper, agora na API Python em processo:
a voz ativa é reutilizada, o número de vozes e threads é limitado, o cache é versionado,
escrito de forma atômica e coalesce pedidos simultâneos da mesma frase; os headers
distinguem corretamente `MISS` de `HIT`. Kokoro
82M foi exercitado com o pacote oficial em CPU, mas não substituiu Piper porque elevou
fortemente memória e latência no corpus curto multilíngue.

Em 2026-08-27 foi entregue a primeira fatia do **Laboratório de fala**. O aluno
pode ouvir uma frase cotidiana em velocidade normal ou reduzida, gravar, reproduzir
e, por ação explícita, comparar o que disse com a transcrição do Whisper `base`
multilíngue. O retorno se chama “clareza reconhecida” e mostra palavras reconhecidas,
ausentes ou diferentes. O navegador acrescenta um perfil acústico privado de
ritmo, pausas, proporção de voz e variação de pitch; nenhum dos dois alega medir
sotaque, fonemas ou pronúncia calibrada. O mesmo ASR oferece ditado revisável no
Chat Coach. Respostas novas e persistidas do coach podem ser ouvidas pelo Piper,
e a leitura automática é uma preferência local opt-in que nunca reproduz o
histórico inteiro ao trocar de conversa.

O onboarding passou a consumir um read model agregado: seus resumos mantêm quatro
consultas SQL independentemente do número de perfis. Criar um perfil durante uma
leitura em voo não o faz desaparecer da tela. A troca de idioma com histórico
agora exige confirmação e usa um único serviço para remover revisões, estados,
placement, observações e conversas do idioma anterior; preferências de modelo são
preservadas. Exclusão de perfil usa a mesma fronteira completa.

Na mesma data, Prática, Fala e Chat passaram a consumir `adaptive-policy-v2`. A
Prática reduz dificuldade após uma sequência curta de erros e só aumenta o desafio
depois de evidência suficiente; erros entram na fila de reaprendizagem e reaparecem
em outras frases do mesmo item. A Fala registra somente score e palavras-alvo
problemáticas — nunca áudio ou transcrição —, pede nova tentativa da mesma frase e,
após três tentativas, agenda a continuidade sem prender o aluno. O Chat registra a
análise da LLM apenas como sinal formativo sem atualizar domínio; no turno seguinte,
modela naturalmente o padrão recorrente dentro do assunto antes de uma oportunidade
análoga. O aumento de janela lexical considera a sequência de ranks que realmente
possui conteúdo validado, de modo que lacunas editoriais não bloqueiam o usuário.

O perfil Compose `speech` é opcional e isolado: o contêiner não publica porta, não
tem rede externa, roda sem privilégios e com filesystem somente leitura; somente o
modelo verificado de ~148 MB é montado. A API limita cada gravação a 8 MiB/30 s,
processa uma por vez e não persiste áudio nem transcrição. No hardware local, o ASR
ocupou ~186 MiB em repouso. Uma prova real Piper → WAV → API → whisper.cpp reconheceu
corretamente as 8 palavras de “I take the bus to work every morning.”

O estresse integrado de 2026-08-28 validou todos os quatro módulos em runtime
descartável. Prática/Escuta concluíram 480 operações, o áudio entregou 532 WAVs,
Fala concluiu 8 avaliações reais e Conversa fechou 12 WebSockets concorrentes sem
erro. Um teste adicional com 20 avaliações de fala revelou e corrigiu retenção de
conexões PostgreSQL durante a espera serial do Whisper: depois da correção foram
20/20 respostas em 18,61 s, com `/health` em p95 10,96 ms e zero falhas.

A validação dessa fatia passou em `npm run check`, 8 testes backend focais e 2
cenários Chromium novos (laboratório e ditado revisável). A conversão WebM real,
enviada pelo Nginx final, também reconheceu corretamente as 6 palavras de “Could
you open the window please?”. Navegação e Chat passaram com provider mock; na
rodada externa, 3 cenários passaram e um contrato antigo de segunda sugestão
fantasma falhou porque o OpenCode não a retornou em três tentativas, embora turno,
resposta e análise tivessem sido entregues.

Na validação externa de 2026-08-24, a chave autorizada listou os catálogos Zen/Go. O Muse gratuito passou geração, streaming e JSON Schema. Entre alternativas gratuitas, Ox respondeu bem e mais rápido no cenário curto, mas ignorou o schema; Nemotron foi lento, Hy3 consumiu saída em raciocínio, MiMo retornou `429` e o Muse Go retornou `403` por exigir opt-in do workspace. Como o Contributor Free permite uso de prompts e respostas no treinamento da Meta, o modo permanece explicitamente opt-in e não deve receber dados sensíveis; o modal mostra essa diferença de privacidade por modelo.

Em 2026-08-14, o frontend também recebeu uma refatoração visual responsiva e compacta: shell único para os três modos, hierarquia tipográfica consistente, navegação por modo dentro da sessão, painéis de contexto condensados e explicações secundárias em tooltips acessíveis. No Chat Coach, a conversa passou a usar uma largura editorial controlada e o feedback mostra primeiro apenas a orientação acionável; correções completas, memória pedagógica, métricas e foco da aula ficam em seções recolhíveis. A entrada agora usa perfis progressivamente carregados e organiza modo, perfil e criação sem bloquear a primeira pintura pelas estatísticas.

Em 2026-08-27, a responsividade foi recalibrada com os monitores reais do ambiente:
`3840x2160 @ 150%` e `2560x1600 @ 175%`. O layout agora responde ao viewport CSS
efetivo, não à resolução física: molduras fluidas crescem de 1280 para 1792 px,
o rail pedagógico da Prática vira uma faixa abaixo da atividade no notebook, o
Chat fica limitado a uma largura editorial de 1920 px e instruções secundárias do
Laboratório de fala usam divulgação progressiva. O onboarding passou a caber na
altura útil de ambos os alvos sem scroll horizontal. Dois cenários Chromium fixam
os contratos em `1463x780` e `2560x1320`.

Na mesma rodada, o runtime de LLM foi auditado e comparado no hardware real. Qwen2.5 7B, Qwen3.5 4B, Qwen3.5 9B e Ministral 3 8B foram exercitados com os prompts e schemas da aplicação. O Qwen3.5 9B foi promovido por entregar a melhor qualidade pedagógica, manter todos os contratos estruturados válidos e caber com folga na RTX 4070 Laptop de 8 GB. O runtime usa raciocínio desativado para as interações curtas, e o benchmark ampliado permanece reproduzível em `docs/LOCAL_LLM_SETUP.md`.

O caminho crítico do Chat Coach preserva o aprendizado da telemetria que encontrou microavaliações de 10–14 segundos por tecla no runtime local. Com OpenCode, o Spark voltou à análise durante a digitação sem recriar a fila: o frontend aplica debounce e backpressure latest-only, a API cacheia o resultado multidimensional e o autocomplete reutiliza a sugestão da mesma chamada. Ao enviar, o frontend descarta timers pendentes e a API cancela qualquer análise de rascunho ainda em voo, dando prioridade ao turno do aluno. A API confirma a persistência com `user_message_accepted` antes do streaming, e o Spark também produz a análise rica pós-turno. LanguageTool ficou complementar e opt-in.

A validação da fatia de variedade executou `311` testes backend; lint e build do frontend passaram, o seed foi idempotente no banco local e os `3` cenários Playwright focais da Prática contextual passaram, incluindo o vínculo explícito da frase exibida no submit. O baseline completo anterior de `31` cenários Chromium continua válido, mas não foi integralmente repetido nesta fatia proporcional. O E2E cobre a pausa do avanço contextual, o catálogo Muse/Ox e exige mensagem persistida, resposta não vazia e `teacher_analysis` visível, evitando o falso positivo anterior que confundia texto do editor com mensagem entregue.

Em 2026-08-14, a aplicação recebeu um núcleo de aprendizagem baseado em evidência sem remover os módulos existentes. Spec4 e Lingvist agora compartilham competência explícita, contexto de conteúdo e observações normalizadas; Chat Coach mantém a memória longitudinal e deixou de apresentar uma estimativa de nível derivada apenas de rank como certificação. SM-2 segue produtivo e FSRS 6 opera em sombra até existir calibração longitudinal real.

Também foram adicionados conteúdo contemporâneo autoral/versionado, validação determinística de cloze, prática de fala privada no navegador e limites estritos nos payloads de resposta. Frases placeholder não revisadas deixaram de ser geradas automaticamente.

WordBridge Coach já funciona como uma aplicação local multi-serviço para estudo de vocabulário. O projeto foi além do MVP original e hoje mistura:

- Prática contextual única com cloze inline e SRS
- um modo Chat Coach com LLM local
- TTS local com cache em disco
- LanguageTool para apoio de escrita

O código existe, mas a governança documental antiga gerou múltiplas versões da verdade. A partir desta data, este arquivo passa a registrar o estado oficial do projeto.

Os identificadores internos de banco e alguns caminhos ainda mantêm o prefixo legado `filltheword` por compatibilidade com o ambiente local validado.

- hardening inicial de runtime da API:
  - validações de configuração no startup (`api/app/core/config.py`, `api/app/main.py`)
  - mensagens de configuração em `strict mode` via `STRICT_CONFIG`
  - debug residual em produção substituído por `logger.debug` em pontos ativos (`users.py`, `card_selection_mode_service.py`, `vocabulary_progression.py`)
  - `quick_start.sh` atualizado para nomenclatura WordBridge e alias de porta `WORDBRIDGE_DB_PORT`

## Avaliação executiva em 2026-05-05

O projeto está em uma boa virada de maturidade: o produto local já é útil, a arquitetura principal foi fatiada em serviços menores e o fluxo pedagógico tem sinais explícitos entre Chat Coach, Spec4 e Lingvist. As Fases 5, 6 e 7 do roadmap estão fechadas para o contrato local atual. O risco principal deixou de ser "falta código" e passou a ser "calibrar o comportamento pedagógico com uso real sem perder previsibilidade operacional".

Direção recomendada:

- estabilizar o runtime local padrão `db/api/frontend` como contrato de onboarding antes de novas features
- tratar `audio` e `ai` como perfis opcionais reais, sem quebrar o frontend quando eles não estiverem ativos
- transformar a memória pedagógica e o `learning_context` em métricas avaliáveis, com regressões pequenas e repetíveis
- reduzir drift entre Vite, Nginx containerizado e CI para que bugs de UI não pareçam problemas de produto
- priorizar feedback visível para falhas de usuário, especialmente criação de perfil, sessão de estudo e chat
- antes de expandir IA local, medir latência, fallback e qualidade pedagógica com prompts/dados fixos

## Ponto de retomada

- workspace atual: `/home/edann/projects/wordbridge-coach`
- repositório GitHub: `EliseuODaniel/wordbridge-coach`
- branch de trabalho desta evolução: `main`
- destino solicitado para publicação: `origin/main`
- a rodada inclui a migration `20260814000100`, serviços de competência/conteúdo/FSRS, integração frontend e testes focais

Arquivos mais importantes para a próxima leitura:

- `docs/PROJECT_STATUS.md`
- `docs/ROADMAP.md`
- `docs/DECISIONS.md`
- `docs/CALIBRATION.md`
- `docs/RELEASE_CHECKLIST.md`
- `frontend/nginx.conf`
- `api/app/services/chat_profile_service.py`
- `api/scripts/export_pedagogy_calibration.py`
- `api/app/services/lingvist_difficulty_service.py`
- `api/app/services/lingvist_payload_service.py`
- `frontend/src/components/useLingvistSession.ts`
- `frontend/src/components/useChatCoachSession.ts`
- `frontend/src/components/AnalysisPanel.tsx`
- `frontend/src/components/LearningContextPanel.tsx`
- `tests/e2e/tests/lingvist-session.spec.ts`
- `tests/e2e/tests/chat-coach.spec.ts`
- `tests/e2e/tests/mode-switch.spec.ts`
- `tts/app/services/tts_service.py`

## Estado atual do produto

### Baseline tecnico validado nesta fase

- validação de hardening de 2026-08-24: backend completo com `284 passed`; o antigo script manual indevidamente coletado pelo pytest deixou de ser tratado como teste automatizado
- frontend de 2026-08-24: lint, typecheck e build Vite `8.2.1` passaram
- Compose de 2026-08-24: stack padrão e perfis `audio`/`ai` passaram em `docker compose config --quiet`
- smoke isolado de 2026-08-24: build, migrations, seed, health, frontend, criação de perfil e primeiro card passaram; stack e volumes temporários foram removidos
- E2E Chromium completo de 2026-08-24: `31 passed` em um único projeto Chromium, incluindo Prática contextual, Chat Coach, insights, troca de modo, smoke e perfis
- TTS Piper de 2026-08-24: API Python 1.7, downloader corrigido, health condicionado a voz real e WAV PCM validado para `en`, `es`, `fr` e `pt`; no runtime HTTP final, carga fria ficou em `0,9–1,1 s`, geração quente em ~`0,28 s` e cache em `0,002–0,003 s`, com ~`160–180 MiB` para supervisor, watcher e uma voz carregada
- validação final de 2026-08-14: backend completo com `268 passed, 1 skipped`; banco PostgreSQL de teste executado em série
- cadeia Alembic reaplicada em schema descartável realmente vazio, da primeira revision até `20260814000100 (head)`; compatibilidade ORM pós-migration confirmada por `3 passed`
- frontend sincronizado com `npm ci`, validado com Vite `8.2.1` e `@vitejs/plugin-react` `6.0.5`; lint, typecheck e build de produção passaram e `npm audit` reportou `0 vulnerabilities`
- `seed_data.py --reset` validado em PostgreSQL descartável já populado: o reset respeitou a ordem das chaves estrangeiras, preservou identidades não demonstrativas e recriou 73 palavras, 112 sentenças/cards e 112 estados iniciais
- `./scripts/smoke_local.sh --keep-running`: OK com build limpo, migration completa, 112 sentenças/cards totais, seed contemporâneo idempotente e primeiro payload Spec4 restrito a conteúdo `approved`/`literary`, com competência e validação de conteúdo
- suíte Chromium completa sobre a imagem final: `40 passed`; stack e volumes descartáveis removidos depois da validação
- `docker compose config --quiet`: OK depois da remocao do campo `version` obsoleto e da consolidacao do bloco compartilhado dos servicos LLM
- `./scripts/frontend_tooling.sh check`: OK no fluxo Dockerizado suportado para ambiente híbrido Windows/WSL
- `./scripts/frontend_tooling.sh check`: OK em 2026-04-24 depois da criação do smoke e ajustes de runtime; npm audit ainda reporta `13 vulnerabilities (5 moderate, 8 high)`
- `./scripts/smoke_local.sh`: OK em 2026-04-28 no stack padrão `db/api/frontend`, com build, migrations, seed, health, frontend, criação de perfil e primeiro card; a stack temporária foi derrubada ao final
- `./scripts/smoke_local.sh`: OK em 2026-05-05 com stack principal simultaneamente ativa; o smoke temporário usou `55433`, `18000`, `13007` e subnet `172.29.0.0/16`, aplicou migrations/seed, validou health/frontend, criou perfil e carregou primeiro card
- `docker build -t wordbridge-coach-frontend-ci-check -f frontend/Dockerfile frontend`: OK em 2026-05-05 após remover a dependência de `frontend/.env.production` no build containerizado
- `cd tests/e2e && BASE_URL=http://127.0.0.1:3007 npm run test:ci`: OK em 2026-04-28 contra `db/api/frontend` com `WORDBRIDGE_DB_PORT=55432`, migrations e seed aplicados; `37 passed`, stack derrubada ao final
- `docker run --rm wordbridge-smoke-api python -c "import importlib.util; assert importlib.util.find_spec('argostranslate') is None"`: OK, confirmando que Argos não está no runtime base
- `docker compose --profile audio build tts`: OK em 2026-04-28 com runtime Piper-only; build local observado em aproximadamente 25s e imagem `wordbridge-coach-tts` com cerca de 133 MB
- `docker run --rm wordbridge-coach-tts piper --help >/dev/null`: OK
- `docker run --rm wordbridge-coach-tts python -c "from app.services.tts_service import TTSService; print('tts import ok')"`: OK
- `WORDBRIDGE_DB_PORT=55432 docker compose --profile audio config --quiet`: OK em 2026-05-05
- `WORDBRIDGE_DB_PORT=55432 docker compose --profile ai config --quiet`: OK em 2026-05-05; runtime completo do perfil `ai` continua condicionado a modelos GGUF em `llm_models/`, GPU NVIDIA/CUDA e portas livres
- `WORDBRIDGE_DB_PORT=55432 docker compose config` agora resolve `CHAT_LLM_PROVIDER=mock` e `CHAT_LLM_STRICT=false` para o stack padrão, mantendo o Chat Coach funcional sem o perfil `ai`
- `docker run --rm wordbridge-coach-tts piper --help >/dev/null`: OK em 2026-05-05
- validação runtime completa dos perfis opcionais em 2026-05-05: não executada para não colidir com listeners existentes de outro projeto (`eduassist-api-core` em `8001` e `eduassist-keycloak` em `8080`); `8010`, `8081` e `8082` estavam livres
- `WORDBRIDGE_TTS_PORT=18101 docker compose --profile audio up -d tts` + `curl -fsS http://127.0.0.1:18101/health`: OK em 2026-05-05; serviço removido após validação
- `WORDBRIDGE_LANGUAGETOOL_PORT=18110 docker compose --profile ai up -d languagetool` + `curl -fsS http://127.0.0.1:18110/v2/languages`: OK em 2026-05-05; serviço removido após validação
- LLM local completo em 2026-05-05: não iniciado porque havia apenas cerca de 3.3 GB de VRAM livre com outro LLM ativo; modelos GGUF e GPU foram detectados
- `docker run --rm wordbridge-coach-tts python -c "from app.main import app; from app.services.tts_service import TTSService; print('tts-app-import-ok')"`: OK em 2026-05-05
- `WORDBRIDGE_DB_PORT=55432 docker compose --profile ai up -d languagetool` + `curl -fsS http://127.0.0.1:8010/v2/languages`: OK em 2026-05-05; o serviço foi removido após validação
- precondições `ai` observadas em 2026-05-05: modelos GGUF presentes em `llm_models/` e GPU NVIDIA disponível (`RTX 4070 Laptop GPU`, 8188 MiB); LLM principal ainda bloqueado por porta `8080` ocupada
- `cd tests/e2e && PATH="$HOME/.local/bin:$PATH" CI=1 BASE_URL=http://127.0.0.1:3007 npx playwright test --config=playwright.ci.config.ts tests/chat-coach.spec.ts tests/mode-switch.spec.ts --project=chromium`: OK em 2026-05-05 (`3 passed`)
- `python3 -m py_compile api/scripts/export_pedagogy_calibration.py`: OK em 2026-05-05
- `WORDBRIDGE_DB_PORT=55432 docker compose exec -T api python scripts/export_pedagogy_calibration.py --username demo`: OK em 2026-05-05, exportando `calibration_focus`, métricas cruas e projeção interna de analytics
- calibração de 2026-05-05: `retention_band=unknown` deixou de gerar `recommended_pace=accelerate`; o export do usuário `demo` passou a `difficulty_signal=on_target`, `recommended_pace=balance` e `recommended_mode=spec4`
- rodada de calibração pós-merge em 2026-05-05: três perfis novos passaram por Spec4, Lingvist e Chat Coach via WebSocket em runtime mock (`CHAT_LLM_PROVIDER=mock`, porque o LLM real seguia bloqueado por VRAM/portas). Os exports ficaram coerentes com os cenários: perfil estável (`stable/accelerate/chat`), perfil de suporte (`fragile/stabilize/lingvist`) e perfil misto (`fragile/stabilize/lingvist`); em todos, `projection.needs_dedicated_store=false`.
- smoke WebSocket do Chat Coach no stack padrão em 2026-05-05: API recriada sem overrides de LLM, provider resolvido como mock e turno concluído com sucesso; desde 2026-08-24, o contrato é `user_message -> user_message_accepted -> assistant_stream_token* -> assistant_done`
- `cd api && TMPDIR=/home/edann/projects/wordbridge-coach/.tmp_pytest PYTHONPATH=. .venv/bin/python -m pytest tests/test_pedagogical_metrics_eval.py -q`: OK em 2026-05-05 (`9 passed`)
- `cd tests/e2e && PATH="$HOME/.local/bin:$PATH" CI=1 BASE_URL=http://127.0.0.1:3007 npx playwright test --config=playwright.ci.config.ts tests/chat-coach.spec.ts tests/mode-switch.spec.ts --project=chromium`: OK em 2026-05-05 (`3 passed`, nova rodada)
- rodada manual headless em 2026-05-05: criação de perfil, Spec4, Lingvist, retorno para Spec4, abertura do Chat Coach, envio curto e export de calibração pós-sessão; sinais coerentes com erro real (`support_needed/stabilize/lingvist`) e perfil novo (`unknown/balance/spec4`)
- `cd api && TMPDIR=/home/edann/projects/wordbridge-coach/.tmp_pytest PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_pedagogical_prompt_snapshots.py tests/test_llamacpp_provider_sse.py tests/test_chat_text_service.py -q`: OK (`13 passed`)
- `cd api && TMPDIR=/home/edann/projects/wordbridge-coach/.tmp_pytest PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_pedagogical_metrics_eval.py tests/test_lingvist_difficulty_service.py -k 'not sentence_selection' -q`: OK (`14 passed, 1 deselected`)
- tentativa de rodar `tests/test_pedagogical_metrics_eval.py tests/test_lingvist_difficulty_service.py` completo nesta retomada: bloqueada porque o Postgres local em `localhost:5433` não estava ativo; a parte pura da suíte foi validada
- `cd api && TMPDIR=/home/edann/projects/wordbridge-coach/.tmp_pytest PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_chat_profile_service.py tests/test_pedagogical_metrics_eval.py -q`: OK (`15 passed`)
- `cd api && TMPDIR=/home/edann/projects/wordbridge-coach/.tmp_pytest PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_config_runtime.py -q`: OK (`6 passed`)
- `bash -n scripts/db_backup.sh scripts/db_restore.sh`: OK
- `./scripts/db_backup.sh --help`: OK
- `./scripts/db_restore.sh --help`: OK
- `cd api && TMPDIR=/home/edann/projects/wordbridge-coach/.tmp_pytest PYTHONPATH=. .venv/bin/python -m pytest tests/test_config_runtime.py tests/test_pedagogical_metrics_eval.py tests/test_chat_turn_service.py tests/test_chat_generation_service.py -q`: OK (`12 passed`)
- `cd api && TMPDIR=/home/edann/projects/wordbridge-coach/.tmp_pytest PYTHONPATH=. .venv/bin/python -m pytest tests/test_lingvist_difficulty_service.py -k 'not sentence_selection' -q`: OK (`6 passed, 1 deselected`)
- `WORDBRIDGE_DB_PORT=55433 docker compose -p wordbridge-smoke up -d --build db api frontend`: OK em volume novo depois de tornar `scripts/init.sql` agnóstico de tabelas
- `docker compose -p wordbridge-smoke exec -T api alembic upgrade head`: OK
- `docker compose -p wordbridge-smoke exec -T api python scripts/seed_data.py`: OK
- `curl -fsS http://localhost:8000/health`: OK
- `curl -fsS http://localhost:3007 >/dev/null`: OK
- `docker build -t wordbridge-coach-frontend-localcheck -f frontend/Dockerfile frontend`: OK
- `python3 -m py_compile api/app/services/card_selection.py api/app/api/api_v1/endpoints/cards.py`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/integration/test_spec4_card_selection.py -q`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_answer_service.py -q`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_progress_service.py -q`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_response_service.py -q`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_submission_service.py -q`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_spec4_service.py -q`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_lingvist_service.py -q`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_selection_payload_service.py -q`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_selection_policy_service.py -q`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_selection_query_service.py -q`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_selection_fallback_service.py -q`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_card_selection_progress_service.py -q`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/test_chat_utilities.py -q`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/integration/test_chat_websocket_flow.py -q`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest tests/integration/test_themes_stats.py -q`: OK
- `python3 -m py_compile api/app/api/api_v1/endpoints/chat.py api/tests/test_chat_utilities.py`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest -o addopts='' tests/test_chat_utilities.py -W default -rw`: OK sem warnings visíveis
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest -o addopts='' tests/integration/test_chat_websocket_flow.py -W default -rw`: OK sem warnings visíveis
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest -o addopts='' tests/integration/test_spec4_card_selection.py -W default -rw`: OK sem warnings visíveis
- `cd api && TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test ./test-runner.sh --spec4`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest -s -q tests/test_chat_feedback_service.py tests/test_chat_delivery_service.py tests/test_chat_text_service.py tests/test_chat_generation_service.py tests/test_llamacpp_provider_sse.py tests/test_lingvist_difficulty_service.py tests/integration/test_chat_websocket_flow.py`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest -s -q tests/test_chat_profile_service.py tests/test_chat_conversation_service.py tests/test_chat_feedback_service.py tests/test_chat_delivery_service.py tests/test_chat_text_service.py tests/test_chat_generation_service.py tests/test_chat_context_service.py tests/test_llamacpp_provider_sse.py tests/test_chat_coach_mock_provider.py tests/test_lingvist_difficulty_service.py tests/integration/test_chat_websocket_flow.py`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest -s -q tests/test_chat_profile_service.py tests/test_chat_conversation_service.py tests/test_chat_context_service.py tests/test_chat_text_service.py tests/test_chat_generation_service.py tests/test_chat_delivery_service.py tests/test_chat_endpoint_adapter_service.py tests/test_chat_turn_service.py tests/test_chat_utilities.py tests/integration/test_chat_websocket_flow.py`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest -s -q tests/test_chat_profile_service.py tests/test_chat_conversation_service.py tests/test_chat_delivery_service.py tests/test_chat_endpoint_adapter_service.py tests/test_chat_utilities.py tests/test_lingvist_payload_service.py tests/test_card_lingvist_service.py tests/test_card_spec4_service.py tests/integration/test_chat_websocket_flow.py tests/integration/test_spec4_card_selection.py`: OK
- `cd api && PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest -s -q tests/integration/test_chat_websocket_flow.py`: OK
- `python3 -m py_compile api/app/services/chat_profile_service.py api/app/services/chat_delivery_service.py api/app/services/chat_conversation_service.py api/app/services/lingvist_payload_service.py api/app/services/card_spec4_service.py api/app/services/chat_endpoint_adapter_service.py api/app/schemas/chat.py api/app/schemas/card.py api/app/schemas/lingvist.py`: OK
- `Playwright` focal de `tests/e2e/tests/study-session.spec.ts` e `tests/e2e/tests/lingvist-session.spec.ts`: OK localmente com `Node v20.20.2` Linux no PATH da thread, `api/frontend` rebuildados e `14 passed`
- `docker build -t wordbridge-coach-frontend-localcheck -f frontend/Dockerfile frontend`: OK com `frontend/nginx.conf` incluindo proxy dedicado de WebSocket para o Chat Coach
- rename e mudança de workspace validados em `2026-04-22`:
  - `python3 -m py_compile` nos arquivos backend/TTS tocados pelo rename: OK
  - `./scripts/frontend_tooling.sh check`: OK no novo caminho `/home/edann/projects/wordbridge-coach`
  - `docker compose config --quiet`: OK no novo caminho
  - `cd api && TMPDIR=/home/edann/projects/wordbridge-coach/.tmp_pytest PYTHONPATH=. TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test .venv/bin/python -m pytest -s -q tests/test_chat_profile_service.py tests/test_chat_text_service.py tests/test_lingvist_difficulty_service.py tests/test_card_spec4_service.py tests/test_lingvist_payload_service.py tests/integration/test_chat_websocket_flow.py`: OK (`26 passed`)
  - `cd api && TEST_DATABASE_URL=postgresql://ftw_user:ftw_password@localhost:5433/filltheword_test ./test-runner.sh --spec4`: OK (`10 passed`) depois de ajustar o runner para usar `.venv/bin/python -m pytest` e `TMPDIR` estável
  - `cd tests/e2e && PATH="$HOME/.local/bin:$PATH" CI=1 BASE_URL=http://127.0.0.1:3007 npx playwright test tests/smoke.spec.ts tests/user-profile.spec.ts tests/study-session.spec.ts tests/lingvist-session.spec.ts --project=chromium`: OK (`26 passed`)

### Áreas implementadas

- API principal em FastAPI com rotas de cards, stats, settings, users, insights, chat e perfis de LLM
- frontend React com seleção de usuário e três modos de treino
- serviço TTS separado
- compose local com stack padrão reduzida para banco, API e frontend; perfil `audio` habilita TTS local e perfil `ai` habilita Qwen3.5 9B, LanguageTool e perfis opcionais de LLM secundária
- suíte de testes backend e uma suíte E2E Playwright Chromium validada contra o stack padrão `db/api/frontend`

### Áreas que precisam de atenção

- documentação estava espalhada e conflitante
- README anterior misturava estado atual com snapshots antigos de implementação
- há sinais de crescimento orgânico forte em Chat Coach e Lingvist
- o projeto ainda precisa de uma rodada de simplificação arquitetural antes de novas features
- o próximo foco técnico saiu de lint básico e passou para simplificação estrutural dos módulos mais acoplados
- o ambiente de testes do backend voltou a funcionar localmente para a trilha Spec4 e utilitários de chat, mas ainda faltam mais suítes e redução de warnings
- agora existe também um teste integrado do WebSocket do Chat Coach cobrindo `user_message -> stream -> assistant_done -> teacher_analysis`
- o Chat Coach REST e o pipeline de feedback já começaram a ser desacoplados, mas o loop WebSocket ainda concentra muita responsabilidade
- o bloco `handle_user_message` já perdeu parte da duplicação estrutural, da persistência, do congelamento de feedback, do payload final e da geração/envio de teacher analysis, mas ainda concentra coordenação demais para um único handler
- o `handle_user_message` agora já delega também a finalização do turno do assistente e a persistência/envio de `teacher_analysis`, então o restante do debt nesse fluxo ficou mais concentrado em orquestração e warnings do que em blocos repetidos
- o fixture de banco dos testes backend ficou mais resiliente para execuções seriais repetidas, reduzindo falhas por resíduos de schema e enums PostgreSQL
- o backend agora centraliza mais do tempo UTC em helper compartilhado e já migrou parte dos schemas/configs quentes para padrões atuais de Pydantic
- a trilha principal de chat backend ficou sem warnings visíveis nas validações direcionadas; o maior volume residual agora está concentrado fora desse miolo
- a trilha Spec4 também ficou sem warnings visíveis nas validações direcionadas, então o debt residual de warnings saiu do fluxo principal de cards
- as suítes que compartilham o mesmo banco de teste devem rodar em série; em paralelo elas brigam pelo ciclo `create_all/drop_all`
- o `StudySession` agora concentra principalmente composição visual e delega coordenação de sessão para `useStudySession.ts`
- o `ChatCoachSession` agora também centraliza melhor cleanup local de autocomplete, foco do composer e desconexão do WebSocket, reduzindo coordenação espalhada no componente
- o `ChatCoachSession` agora também isola helpers locais de mensagens, scroll e limpeza do composer em `chatCoachSessionHelpers.ts` e callbacks mais focados, reduzindo repetição dentro do componente
- o `ChatCoachSession` agora também delega o bootstrap da conversa e a criação do `ChatWS` para `chatCoachSessionTransport.ts`, enquanto `chatWs.ts` já consome tipos direto de `apiChat`, reduzindo mais um pedaço de coordenação local e de acoplamento com a fachada antiga
- o `ChatCoachSession` agora também concentra os sinais de draft em um state object com helpers locais em `chatCoachSessionFeedback.ts`, reduzindo o espalhamento de `setState` de feedback/autocomplete no componente
- o bloco visual do composer do `ChatCoachSession` agora também vive em `ChatCoachComposer.tsx`, deixando o componente principal mais focado em estado e callbacks da sessão
- a área de mensagens, streaming e botão `jump to latest` do `ChatCoachSession` agora também vive em `ChatCoachMessagePane.tsx`, reduzindo mais um bloco de UI densa do componente principal
- o header e a tela de carregamento do `ChatCoachSession` agora também vivem em `ChatCoachHeader.tsx` e `ChatCoachLoading.tsx`, reduzindo o ruído visual restante do container
- a coordenação de estado, timers, bootstrap, scroll e lifecycle do `ChatCoachSession` agora também vive em `useChatCoachSession.ts`, deixando `ChatCoachSession.tsx` como composição fina da tela
- o `LingvistSession` agora concentra principalmente o shell visual do modo e delega reset, preload, playback e coordenação de rodada para `useLingvistSession.ts`
- o `frontend/src/services/api.ts` agora também delega o cliente Axios, os helpers de erro e as APIs por domínio para `apiClient.ts`, `apiErrors.ts`, `apiCards.ts`, `apiUsers.ts`, `apiInsights.ts`, `apiChat.ts`, `apiLlmProfiles.ts` e `apiHealth.ts`, reduzindo o hotspot sem mudar os imports externos
- os consumidores principais do frontend já passaram a importar APIs e tipos direto dos módulos de domínio, então `frontend/src/services/api.ts` ficou de fato como fachada compatível e não mais como ponto central de acoplamento
- o restante do `frontend/src` já não importa mais de `services/api`, então a fachada compatível ficou como camada de transição e não mais como dependência real dos fluxos principais
- a troca entre `Spec4` e `Lingvist` agora passa pelo shell React em vez de recarregar a página, o que reduz acoplamento com URL e deixa a navegação entre modos mais consistente
- o repositório agora tem `AGENTS.md` por área em `api/`, `frontend/`, `tts/` e `tests/e2e/`, além de um guia oficial de setup em `docs/CODEX_SETUP.md`
- as skills repo-locais agora cobrem também readiness de Codex, fatias de endpoint backend e fatias de sessão frontend
- existe um quality gate inicial em `.github/workflows/quality.yml` para frontend e trilhas críticas de backend
- o `chat.py` perdeu mais um pouco de acoplamento no loop WebSocket, com setup, dispatch e payloads de erro mais padronizados
- o fluxo `user_message` do Chat Coach agora também está mais encapsulado, e a `teacher_analysis` passou a preferir contexto real das mensagens do aluno em vez de depender apenas de `session_summary`
- a sessão WebSocket do Chat Coach agora resolve suas dependências por um runtime dedicado, reduzindo setup espalhado no endpoint
- o runtime e o roteamento base do WebSocket do Chat Coach agora vivem em `api/app/services/chat_runtime_service.py`, deixando `chat.py` mais próximo de uma fronteira de endpoint
- a coordenação do turno `user_message` do Chat Coach agora também saiu do endpoint e passou a viver em `api/app/services/chat_turn_service.py`, reduzindo o peso de `chat.py`
- o fluxo de `draft_update` e `request_autocomplete` do Chat Coach agora também é orquestrado por `api/app/services/chat_draft_service.py`, deixando os handlers do endpoint mais finos
- a montagem de `draft_feedback` e as integrações com `micro_eval` e LanguageTool do Chat Coach agora vivem em `api/app/services/chat_feedback_service.py`, reduzindo mais uma camada de detalhe em `chat.py`
- a construção de contexto de geração e de teacher analysis do Chat Coach agora também vive em `api/app/services/chat_context_service.py`, mantendo `chat.py` mais focado em adaptação de borda
- a persistência de mensagens e os payloads/eventos finais do Chat Coach agora também vivem em `api/app/services/chat_delivery_service.py`, deixando `chat.py` com menos efeito colateral direto
- os helpers puros de prompt, configuração de geração, fallback e sanitização do Chat Coach agora também vivem em `api/app/services/chat_text_service.py`, deixando `chat.py` quase todo como camada adaptadora
- o streaming do assistente e a geração com fallback de `teacher_analysis` do Chat Coach agora também vivem em `api/app/services/chat_generation_service.py`, reduzindo mais uma camada operacional de `chat.py`
- o estado em memória de throttle/cache de draft do Chat Coach agora também vive em `api/app/services/chat_draft_state_service.py`, reduzindo mais um detalhe operacional de `chat.py`
- o lifecycle do endpoint WebSocket do Chat Coach agora também vive em `api/app/services/chat_websocket_service.py`, deixando `chat.py` mais próximo de uma borda fina
- os handlers de evento do WebSocket do Chat Coach agora também vivem em `api/app/services/chat_handler_service.py`, tirando de `chat.py` a montagem repetida de state/helpers por evento
- os adapters configurados por ambiente do Chat Coach agora também vivem em `api/app/services/chat_endpoint_adapter_service.py`, deixando `chat.py` com menos closures e menos wiring local
- o bundle `ChatHandlerDeps` do Chat Coach agora também é montado por `api/app/services/chat_handler_service.py`, removendo mais um bloco de configuração direta de `chat.py`
- o bundle `ChatWebSocketSessionDeps` do Chat Coach agora também é montado por `api/app/services/chat_websocket_service.py`, deixando `chat.py` quase só com a superfície FastAPI
- o lookup e a serialização do bloco REST do Chat Coach agora também vivem em `api/app/services/chat_rest_service.py`, reduzindo o miolo restante de `chat.py`
- a criação, listagem, listagem de mensagens e remoção de conversas do Chat Coach agora também vivem em `api/app/services/chat_conversation_service.py`, reduzindo mais um bloco REST de `chat.py`
- `chat.py` também deixou de manter wrappers REST locais redundantes para lookup e serialização, passando a chamar `chat_rest_service` diretamente nos endpoints HTTP
- o enriquecimento do payload Lingvist agora também vive em `api/app/services/lingvist_payload_service.py`, reduzindo o peso de `cards.py` sem mexer na regra de seleção
- o bootstrap local de dados demo e o autofill de traduções Lingvist agora também vivem em services dedicados, reduzindo mais uma camada operacional de `cards.py`
- o fluxo legado de `/cards/next` agora também vive em `api/app/services/card_next_service.py`, deixando `cards.py` mais próximo de uma borda HTTP
- `cards.py` também deixou de manter wrappers locais redundantes para os fluxos legado, Spec4 e Lingvist, passando a chamar os services diretamente nos endpoints
- a resolução de `user_id` padrão e a serialização comum de `CardResponse` agora também vivem em `api/app/services/card_response_service.py`, deixando `cards.py` com menos regra incidental de borda
- o fluxo de `submit_answer` agora também delega criação de `UserCardState`, `ReviewEvent`, aplicação do resultado SM-2 e serialização de `AnswerResponse` para `api/app/services/card_answer_service.py`
- a orquestração agregada pós-resposta de `submit_answer` agora também delega stats diárias, rolling accuracy, relearn, theme stats e progressão Spec4 para `api/app/services/card_progress_service.py`
- o `submit_answer` agora delega quase todo o fluxo para `api/app/services/card_submission_service.py`, deixando `cards.py` mais próximo de um adaptador de FastAPI
- o `next-spec4` agora também delega seleção e serialização para `api/app/services/card_spec4_service.py`, reduzindo mais um bloco de orquestração em `cards.py`
- o `next-lingvist` agora também delega seleção com override de mix, montagem do payload enriquecido e commit para `api/app/services/card_lingvist_service.py`
- `CardSelectionService` agora também delega a criação/garantia de `Card` e a montagem do payload comum para `api/app/services/card_selection_payload_service.py`
- `CardSelectionService` agora também delega as regras de mistura e decisão de tentativa de card novo para `api/app/services/card_selection_policy_service.py`
- `CardSelectionService` agora também delega queries de review, relearn, backlog e anti-repetição correta para `api/app/services/card_selection_query_service.py`
- `CardSelectionService` agora também delega o fallback de card elegível e o lookup legado por rank para `api/app/services/card_selection_fallback_service.py`
- a atualização de progressão Spec4 após resposta correta agora também vive em `api/app/services/card_selection_progress_service.py`, permitindo limpar o legado residual de `CardSelectionService`
- `CardSelectionService` agora também centraliza o fechamento comum de seleção em um helper interno, reduzindo duplicação entre os caminhos `new`, `review`, `relearn` e `fallback`
- `VocabularyProgressionService` deixou de depender de idioma hardcoded para partes centrais da progressão, e agora respeita melhor a lingua alvo do usuário
- existe agora cobertura focal para progressão em `api/tests/test_vocabulary_progression.py`
- o `UserSelection` agora concentra principalmente composição da tela e delega criação/edição/remoção/atalhos para `useUserSelection.ts`, `UserProfileCreateForm.tsx` e `UserProfileEditModal.tsx`
- o frontend ganhou um runner oficial em Docker (`./scripts/frontend_tooling.sh`) para estabilizar `lint`, `typecheck` e `build` em ambiente híbrido Windows/WSL
- o quality gate agora cobre explicitamente `typecheck`, `docker compose config --quiet`, novos testes focais de plataforma/insights/request-user/card-selection-mode e a suíte E2E Chromium completa em `tests/e2e/playwright.ci.config.ts`
- o stack padrão deixou de exigir LLM local, LanguageTool e TTS para subir; os perfis `ai` e `audio` passaram a ser opcionais conforme o fluxo
- o serviço `tts` opcional agora usa runtime Piper-only, sem Coqui/Torch/librosa/numpy na imagem do perfil `audio`
- o runtime principal da API agora usa configuração de pool coerente com o banco: `StaticPool` fica restrito a SQLite em memória, enquanto PostgreSQL usa pool padrão com `pool_pre_ping`
- o frontend passou a consumir URLs relativas (`/api` e `/api/tts`) no bundle de produção, com proxy explícito no Vite para desenvolvimento local
- o proxy de desenvolvimento do Vite agora vive em `frontend/viteProxy.ts`, explicita a rota WebSocket do Chat Coach, permite sobrescrever targets por `WORDBRIDGE_API_PROXY_TARGET`/`WORDBRIDGE_TTS_PROXY_TARGET` e não mantém mais o proxy legado divergente de `/api/audio`
- `stats` e `settings` deixaram de depender de bootstrap implícito do usuário demo; os endpoints agora exigem `user_id` explícito na borda de leitura
- o lookup e a serialização de insights por palavra/card agora vivem em `api/app/services/insights_service.py`, reduzindo drift entre backend e frontend
- `CardSelectionService` agora delega a orquestração por modo para `api/app/services/card_selection_mode_service.py`, reduzindo o miolo residual mais acoplado
- `CardSelectionService` agora também delega montagem de payload, novo/review/fallback/relearn para `api/app/services/card_selection_resolution_service.py`, encerrando o hotspot residual de resolução dentro do service principal
- o `MockLLMProvider` agora ficou como adaptador fino e delega análise, respostas conversacionais e payloads pedagógicos para `mock_text_analysis.py`, `mock_chat_responses.py` e `mock_feedback_payloads.py`
- os providers reais do Chat Coach agora também tentam usar structured outputs para `micro_eval`, autocomplete e `teacher_analysis`, com fallback seguro para o mock quando o runtime não responde ou não entrega JSON válido
- o payload de feedback do Chat Coach agora também inclui `self_check_prompt` e `encouragement`, e a sidebar mostra além disso `strengths`, `focus_areas` e `reflection_question` vindos da `teacher_analysis`
- o Chat Coach agora também deriva um perfil pedagógico longitudinal a partir de `User` + histórico recente de `teacher_analysis`, e cada nova conversa já nasce com memória de strengths, focus areas, scaffolding e idioma de feedback
- a `teacher_analysis` agora também devolve `student_profile` e `session_summary` atualizados no evento WebSocket, e a sidebar mostra esse "coach memory" ao lado do feedback do turno atual
- os textos pedagógicos do Chat Coach agora também se alinham ao `language_preference` do aluno nas prompts estruturadas e no mock provider, enquanto rewrites, sugestões e exercícios continuam no idioma-alvo
- a introdução de novos cards no modo Lingvist agora também usa lookahead ponderado por frequência em vez de sempre pegar mecanicamente o menor rank do pool, preservando a ordem pedagógica mas com variedade real
- o Chat Coach agora também persiste um `pedagogical_state` explícito no `student_profile_json`, recalcula um `lesson_frame` adaptativo a cada `teacher_analysis` e registra snapshots desse frame em `chat_lesson_history`
- o evento WebSocket `teacher_analysis` agora também devolve o `lesson_frame` adaptativo já atualizado, e a sidebar do chat mostra goal, primary focus, expected intent e stage da iteração atual
- os modos `Spec4` e `Lingvist` agora também consomem um `learning_context` compartilhado a partir da memória pedagógica mais recente do Chat Coach, deixando o foco atual, o objetivo da sessão e o motivo pedagógico do card visíveis no frontend
- o `student_profile_json` agora também carrega `pedagogical_metrics` explícitos derivados de `UserCardState`, `ReviewEvent` e `UserSessionStats`, com sinais de retenção, pressão de review, pacing e prontidão de CEFR
- o `lesson_frame_json` agora também projeta esses sinais em `diagnostics`, e o prompt do Chat Coach passou a usar retenção, dificuldade e pacing além do histórico textual
- o perfil de dificuldade do Lingvist agora também desacelera ou acelera com base nesses sinais reais, ajustando dificuldade-alvo de sentença, comprimento e tamanho do pool antes da seleção
- os painéis de `learning_context` e da sidebar do Chat Coach agora mostram esses sinais adaptativos na UI, e o input inline do Lingvist ganhou `data-testid` estável para remover flakiness do E2E
- existe agora uma suíte determinística de avaliação pedagógica em `api/tests/test_pedagogical_metrics_eval.py`, cobrindo cenários de suporte, equilíbrio e aceleração
- a suíte pedagógica agora também compara usuários simulados contra o baseline de fase do Lingvist para garantir que suporte/aceleração mudem dificuldade, tamanho de pool e comprimento de sentença em passos previsíveis
- existe agora também uma suíte de snapshots determinísticos para `teacher_analysis` em `api/tests/test_pedagogical_prompt_snapshots.py`, cobrindo contrato de idioma/scaffolding do prompt e schema strict dos structured outputs
- analytics pedagógico permanece sem endpoint/tabela própria nesta fase; `build_pedagogical_analytics_projection()` explicita a projeção atual a partir de JSON de conversa, snapshots de lesson frame e métricas cruas existentes
- a decisão de analytics foi revalidada com exports de calibração pós-merge: mesmo com perfis estável, suporte e misto, a projeção atual continuou suficiente para o ciclo local de revisão pedagógica
- o contrato de configuração agora é versionado em `.env.example`; `.env` continua local/ignorado, compose injeta defaults locais explícitos e staging/produção devem usar `DEBUG=false`, `STRICT_CONFIG=true` e `SECRET_KEY` gerado fora do repositório
- o Chat Coach usa mock como provider padrão no stack base; LLM real exige opt-in explícito com `CHAT_LLM_PROVIDER=llamacpp`, `CHAT_LLM_STRICT=true` e perfil `ai`
- existe fluxo local de backup/restore do Postgres via `scripts/db_backup.sh` e `scripts/db_restore.sh`; dumps ficam em `backups/`, ignorado pelo Git, e restore exige `--yes`
- existe protocolo de calibração em `docs/CALIBRATION.md` e checklist de release local em `docs/RELEASE_CHECKLIST.md`
- a API usa `lifespan` para checks de startup e logs de ciclo de vida, mantendo `run_startup_checks()` testável
- o runtime base da API deixou de instalar Argos Translate; tradução offline fica opcional via `INSTALL_ARGOS=true`
- logs mínimos foram adicionados para criação de perfil, seleção de card, turno do Chat Coach e fallback de teacher analysis

### Hotspots residuais

Nesta fase, os hotspots estruturais principais de backend e frontend foram fechados para a trilha pedagógica principal. O que sobra agora é a Fase 8 de calibração e release local:

- revisar a qualidade das métricas pedagógicas com sessões humanas de uso continuado e ajustar limiares de retenção/dificuldade apenas se o mesmo desalinhamento se repetir
- manter analytics projetado via `student_profile_json`, `lesson_frame_json`, `chat_lesson_history` e tabelas cruas até existir necessidade real de dashboard, histórico por período ou consumidor externo
- continuar usando `api/scripts/export_pedagogy_calibration.py` depois de sessões reais para comparar sinais exportados com a percepção do aluno antes de alterar limiares
- manter Chat Coach e troca de modo cobertos por E2E focal, sem transformar o smoke curto em suíte longa
- validar `audio` e `ai` como perfis opcionais em máquinas limpas, registrando portas ocupadas, modelos exigidos, VRAM e tempo de build
- manter `npm audit` limpo e o lockfile sincronizado em toda atualização do toolchain frontend

## Componentes ativos

### Backend

Local: `api/`

Capacidades observadas:

- seleção de cards e regras de progressão
- estatísticas e insights
- configurações de usuário
- modo Chat Coach
- preferências de perfil de LLM
- integração com tradução e LanguageTool

### Frontend

Local: `frontend/`

Capacidades observadas:

- fluxo de seleção de usuário
- Study Session
- Lingvist Session
- Chat Coach Session
- painéis de analytics e componentes auxiliares
- feedback visível para falhas de criação/carregamento/edição/remoção de perfil

### TTS

Local: `tts/`

Capacidades observadas:

- geração e cache de áudio
- endpoints próprios de saúde e áudio
- voz ativa reutilizada em processo, com LRU configurável e cache atômico/versionado

### Infra local

Arquivo principal: `docker-compose.yml`

Serviços hoje definidos:

- `db`
- `db_test`
- `api`
- `tts`
- `llm`
- `llm_chat`
- `llm_teacher`
- `languagetool`
- `frontend`

## Riscos principais

1. O produto prometido em docs antigas não batia mais com o código.
2. Há acoplamento considerável entre modos de estudo, analytics e integrações de IA local.
3. A superfície do `docker-compose.yml` ainda é ampla, mas Postgres e serviços auxiliares agora ficam internos; somente API/frontend são publicados em loopback.
4. O runtime local precisa continuar validando o contrato padrão `db/api/frontend` separado dos perfis opcionais `audio` e `ai`.
5. O stack opcional de IA local ainda precisa de validação separada de VRAM antes de ser recomendado no onboarding principal; o perfil de áudio já tem custo e limites medidos.

## Objetivo desta nova fase

Entrar em um ciclo de refatoração com uma única base documental, reduzindo:

- drift entre docs e código
- acoplamento desnecessário
- ruído histórico no repositório
- custo cognitivo de onboarding

## Próximos passos imediatos

1. Rodar o smoke local em cada mudança de compose, Nginx, startup da API ou contrato frontend/API.
2. Observar o comportamento dos novos `pedagogical_metrics` em uso real e recalibrar os limiares de `retention_band`, `review_pressure` e `recommended_pace` se necessário.
3. Rodar os specs E2E focais de Chat Coach e troca de modo quando a mudança tocar o shell de sessão, perfil de usuário, WebSocket ou proxy frontend/API.
4. Validar `audio` e `ai` fora do smoke padrão, preferindo `docker compose --profile ... config --quiet`, builds direcionados e healthchecks só quando portas/modelos/GPU estiverem disponíveis.
5. Preparar o PR de release local com a lista real de validações executadas, limitações dos perfis opcionais e próximos passos de calibração.
