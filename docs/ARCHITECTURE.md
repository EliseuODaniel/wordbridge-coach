# Architecture

Data de referência: 2026-08-28

## Visão geral

WordBridge Coach é uma aplicação local composta por frontend web, API principal, serviço de TTS, banco PostgreSQL e serviços auxiliares para experiências de IA local.

## Serviços

### Frontend

Local: `frontend/`

Stack observada:

- React 18
- TypeScript
- Vite
- TailwindCSS

Responsabilidades:

- seleção de usuário
- navegação entre modos de treino
- renderização das sessões de estudo
- captura de voz em memória, replay e consentimento explícito para transcrição local
- consumo da API principal e serviços auxiliares

Entradas importantes:

- `frontend/src/App.tsx`
- `frontend/src/components/LingvistSession.tsx`
- `frontend/src/components/ChatCoachSession.tsx`
- `frontend/src/components/SpeakingLabSession.tsx`

### API principal

Local: `api/`

Stack observada:

- FastAPI
- SQLAlchemy
- Alembic
- PostgreSQL
- pytest

Responsabilidades:

- usuários, configurações e progresso
- seleção de cards e lógica de estudo
- estatísticas e insights
- orquestração do Chat Coach
- preferências de LLM
- transcrição local e comparação de clareza reconhecida, sem persistência do áudio

Rotas agregadas em:

- `cards`
- `stats`
- `settings`
- `users`
- `insights`
- `chat`
- `llm-profiles`
- `speech`

Arquivo central:

- `api/app/api/api_v1/api.py`

### TTS

Local: `tts/`

Responsabilidades:

- geração de áudio
- cache de áudio em volume compartilhado
- runtime opcional baseado na API Python do Piper TTS 1.7
- carregamento lazy com LRU de vozes; o limite padrão de uma voz corresponde ao fluxo local de um idioma por sessão
- cache versionado e escrita atômica de WAV; o contrato informa `HIT`/`MISS` sem inferir pelo estado posterior à geração
- Coqui, Torch, Kokoro e providers cloud não fazem parte da imagem local suportada nesta fase

### ASR local

O perfil opcional `speech` executa `whisper.cpp` com o modelo `base` multilíngue.
Ele atende apenas a API pela rede interna `wordbridge-speech-net`: não publica
porta no host, não acessa a internet, roda sem privilégios, com filesystem somente
leitura e apenas `asr_models/` montado como leitura. A API aceita formatos de áudio
allowlisted, lê no máximo 8 MiB, limita a gravação guiada a 30 segundos e serializa
uma transcrição por vez por padrão.

O ASR é um instrumento de transcrição. A comparação determinística palavra a
palavra se chama `recognition_clarity` e nunca é convertida em nota de pronúncia,
fonema ou sotaque. O navegador calcula também um perfil acústico local de ritmo,
pausas, proporção de voz e variação de pitch; essas medidas são orientação
descritiva e continuam sem alegar diagnóstico fonético ou prosódico calibrado.

### Infra local

Arquivo central: `docker-compose.yml`

Dependências observadas:

- PostgreSQL para dados
- volume de áudio para cache
- modelos locais em `llm_models/`
- perfil opcional `ai` para LanguageTool e `llama.cpp`
- perfil opcional `speech` para `whisper.cpp`; o modelo fica em `asr_models/`

Topologia atual de LLM:

- `opencode`: provider real recomendado e opt-in; Muse Spark 1.2 Free atende conversa e análise estruturada, enquanto Ox Alpha Free é opção apenas para conversa

- `llm`: perfil principal recomendado, usando Qwen3.5 9B Q4_K_S quantizado em GGUF
- `llm_chat`: perfil opcional de baixa latência com Phi-3 Mini
- `llm_teacher`: perfil opcional de teacher analysis rápida com Qwen2.5 3B

Topologia operacional padrão:

- stack default: `db`, `api`, `frontend`
- stack com áudio local: `docker compose --profile audio up -d --build`
- stack de fala completo: `docker compose --profile audio --profile speech up -d --build`
- stack com IA externa: `CHAT_LLM_PROVIDER=opencode CHAT_LLM_NETWORK_ENABLED=true ... docker compose up -d --build db api frontend`
- stack com IA local legada: `docker compose --profile ai up -d --build`
- o Chat Coach funciona com provider `mock` no stack padrão; OpenCode não exige perfil Compose; respostas por `llama.cpp` dependem do perfil `ai`; síntese depende de `audio` e transcrição depende de `speech`
- o perfil `audio` usa uma imagem TTS dedicada e sob demanda; modelos Piper ficam no volume `tts_models`, devem ser baixados separadamente na primeira execução e fazem parte do health de prontidão; o modelo do idioma ativo é reutilizado em processo, vozes inativas são liberadas conforme `TTS_MAX_LOADED_VOICES` e misses simultâneos da mesma frase são coalescidos em uma única síntese

## Fronteiras operacionais atuais

- a API usa configuração de engine dependente do backend: `StaticPool` fica restrito a SQLite em memória; PostgreSQL usa pool padrão com `pool_pre_ping`
- endpoints HTTP que usam somente a sessão SQLAlchemy síncrona são funções síncronas e rodam no thread pool do FastAPI; isso impede espera de pool dentro do event loop. Fluxos necessariamente assíncronos concluem transações de leitura antes de aguardar providers: o Chat libera a conexão antes das LLMs e a Fala antes da fila do Whisper
- a API usa `lifespan` do FastAPI para checks leves de startup e logs de ciclo de vida
- configuração local é documentada em `.env.example`; `.env` real fica fora do Git, e ambientes `staging`/`production` devem rodar com `DEBUG=false`, `STRICT_CONFIG=true` e segredo real em `SECRET_KEY`
- backup/restore local do banco usa `pg_dump`/`pg_restore` pelo container `db`; dumps ficam em `backups/` e não fazem parte do repositório
- o frontend gera bundle de produção apontando para rotas relativas (`/api` e `/api/tts`), enquanto o Vite usa um contrato explícito de proxy em `frontend/viteProxy.ts` para API, Chat Coach WebSocket, TTS opcional e `/health`; os targets de desenvolvimento podem ser sobrescritos por `WORDBRIDGE_API_PROXY_TARGET` e `WORDBRIDGE_TTS_PROXY_TARGET`
- o Nginx do frontend resolve o upstream opcional de TTS de forma tardia, permitindo que o stack padrão suba mesmo quando o perfil `audio` está desligado
- `stats` e `settings` exigem `user_id` explícito e não criam mais usuário demo como efeito colateral de endpoints de leitura
- payloads de áudio e TTS usam URLs relativas, reduzindo acoplamento com host fixo
- o lookup e a serialização de insights por palavra/card vivem em um service dedicado, reduzindo duplicação na borda HTTP
- o runtime base da API não instala Argos Translate; tradução offline é extra opcional via `INSTALL_ARGOS=true`
- a configuração tipada resolve `mock`, `opencode`, `llamacpp` e providers compatíveis com OpenAI; `opencode` e `llamacpp` consultam preferências por usuário e providers criados por WebSocket são fechados ao encerrar a sessão
- o catálogo OpenCode é uma allowlist curta: Muse Spark 1.2 Free usa Responses API para conversa/análise; Ox Alpha Free usa Chat Completions somente para conversa; payloads aceitam apenas mensagens textuais e nunca incluem ferramentas ou conteúdo de arquivos
- antes de montar o `ChatCoachSession`, o frontend consulta a política versionada do provider; providers cloud exigem consentimento explícito para texto, contexto recente e contexto pedagógico derivado. O recibo fica apenas no navegador e não autoriza áudio, arquivos, ferramentas ou caminhos
- handshakes WebSocket de navegador usam allowlist exata de `Origin`; Uvicorn limita mensagem/fila e a sessão limita eventos por minuto. Clientes não-browser locais podem omitir `Origin`; exposição fora de loopback permanece proibida sem autenticação/autorização
- o ASR não compartilha a rede externa do Chat Coach: recebe somente bytes de áudio e metadados mínimos (`language` e, no laboratório, `expected_text`); não recebe contexto da conversa, ferramentas ou acesso a arquivos do host
- o modal de modelos filtra opções por capacidade, reconecta o WebSocket após salvar e mostra a política de dados específica; a conversa textual ainda sai da máquina quando OpenCode está ativo

## Fluxos principais

### Prática contextual

1. frontend seleciona usuário
2. frontend pede `/cards/next-practice`; URLs antigas `spec4`/`lingvist` são aliases de navegação para a experiência única
3. API usa explicitamente a estratégia adaptativa, sem depender do campo `User.mode`
4. API injeta `learning_context` derivado da memória pedagógica mais recente quando existir contexto longitudinal de Chat Coach
5. frontend mostra o foco atual, o objetivo da sessão e o racional pedagógico do modo
6. frontend oferece input inline e classifica cada item como `Aprendendo`, `Reaprendendo`, `Revisando` ou `Consolidando`
7. a informação gramatical e o bloco de tradução ficam abaixo da frase; fases guiadas expõem as duas traduções por padrão, enquanto fases de revisão as mantêm recolhidas; toda tradução, áudio ou pista exposta conta como apoio, e um acerto apoiado só vira evidência independente após recuperação futura sem ajuda
8. após acerto, frontend toca a frase e libera prática de fala local; API registra review, suporte, feedback e estatísticas

### Laboratório de escuta

1. reutiliza um card contemporâneo aprovado, mas apresenta somente o áudio Piper
2. a resposta permanece bloqueada até o término de ao menos uma reprodução
3. repetições do estímulo são registradas como `stimulus_plays`, não como pista
4. o submit usa `mode=listening` e `task_type=listening_cloze`; texto e tradução da frase aparecem somente após o acerto
5. a observação atualiza a competência de escuta e `user_lexical_state.listening_*`, sem inferir leitura, escrita ou fala

### Chat Coach

1. frontend abre sessão de chat
2. API combina contexto da conversa, perfil longitudinal do aluno, analytics recentes e provider de LLM
3. durante a digitação, o frontend agrupa mudanças após uma pausa curta e mantém somente o rascunho mais recente enquanto o Spark produz feedback estruturado multidimensional
4. ao enviar, timers de rascunho pendentes são descartados e o backend cancela a microavaliação em voo; o turno submetido tem prioridade sobre feedback efêmero
5. o backend valida o evento e a conversa, persiste a mensagem e emite `user_message_accepted` correlacionado por `client_message_id`; o frontend só então limpa o editor, antes de receber o streaming
6. o prompt de conversa trata a mensagem mais recente como assunto ativo e exige uma resposta “especialista primeiro”: conteúdo, contexto e exemplo vêm antes de qualquer pergunta; cada turno pode ter no máximo uma pergunta, sempre no final
7. o autocomplete reutiliza a sugestão gerada na microavaliação cacheada; ao enviar, o streaming do Spark começa após o ACK e `teacher_analysis` mantém o structured output rico depois da resposta
8. `api/app/services/chat_profile_service.py` deriva o perfil pedagógico de `User` + histórico recente de `teacher_analysis`, agrega `pedagogical_metrics` reais de `UserCardState`, `ReviewEvent` e `UserSessionStats`, mantém um `pedagogical_state` explícito e recalcula `student_profile_json`, `lesson_frame_json` e `session_summary` a cada turno
9. cada atualização de `teacher_analysis` persiste um snapshot do `lesson_frame` em `chat_lesson_history`
10. frontend exibe feedback, análise, sugestões, o "coach memory" e o `lesson_frame` adaptativo atualizado, incluindo scaffolds cognitivos, metacognitivos e motivacionais
11. `VocabularyProgressionService` reaproveita esses sinais para ajustar o perfil Lingvist antes de escolher dificuldade de sentença, faixa de comprimento e pool de lookahead
12. o aluno pode ditar uma mensagem: o navegador grava até 30 segundos, o ASR local devolve texto, e o editor exige revisão/envio explícito; respostas persistidas do coach oferecem reprodução pelo Piper no idioma-alvo
13. o aluno pode iniciar uma missão comunicativa versionada; `active_mission` fixa cenário, papéis, objetivo e critérios de interação/mediação enquanto a adaptação controla apenas o nível de apoio

### Laboratório de fala

1. frontend reutiliza uma frase cotidiana aprovada de `/cards/next-practice`, sem registrar uma revisão SRS
2. aluno ouve o Piper em velocidade normal ou reduzida e grava uma tentativa com `MediaRecorder`
3. replay permanece em uma URL de objeto na memória do navegador
4. após consentimento explícito, o blob é enviado à API e encaminhado somente ao `whisper.cpp` local
5. a API descarta os bytes e alinha deterministicamente frase esperada e transcrição
6. a UI mostra palavras reconhecidas, ausentes ou diferentes e declara os limites do instrumento

## Estado pedagógico compartilhado

O núcleo pedagógico normalizado separa quatro conceitos:

- `learning_skill`: catálogo versionado de competências, modalidade e descritor observável
- `sentence_skill`: mapeamento auditável entre item e competência, explícito no conteúdo curado ou inferido conservadoramente no legado
- `pedagogical_observation`: evento bruto da atividade, incluindo modo, tarefa, acerto, suporte, tentativas e latência
- `learner_skill_state`: projeção interpretável da evidência, com domínio estimado, confiança, independência e próxima prática

O catálogo lexical fica separado do material de exercício:

- `lexical_entry`: lema canônico, classe, rank, origem e versão
- `lexical_sense`: significado ensinável, traduções, registro, domínio e estado editorial
- `lexical_form`: formas escritas/flexionadas e pronúncia, sem tratá-las como novos lemas
- `lexical_chunk`: colocações e unidades multi-palavra auditáveis
- `user_lexical_state`: evidência por sentido em quatro dimensões independentes — receptiva, produtiva, escuta e fala

`Word` permanece como adaptador do conteúdo legado e aponta para `lexical_sense`. O
sync idempotente `sync_lexical_catalog.py` projeta o legado para o catálogo sem
apagar nem duplicar agendas existentes.

Cada item da Prática contextual projeta a mesma competência e o mesmo contexto de conteúdo independentemente da fase. A faixa CEFR exibida é instrucional e nunca é apresentada como certificação. Como o produto é estritamente local e sem autenticação nesta fase, a API expõe placement, grafo de competências e calibração por perfil local; implantações não locais devem adicionar autenticação/autorização antes de publicar essas rotas.

### Scheduling

- SM-2 continua sendo a fonte de verdade do agendamento em produção.
- `fsrs==6.3.0` calcula estado, retrievability e próximo intervalo em modo sombra por evento.
- a telemetria FSRS é persistida no estado do card e no evento de revisão, mas não altera a fila do aluno.
- a promoção de FSRS exige dados reais de recordação atrasada, comparação de calibração e plano de rollback; testes sintéticos não satisfazem esse gate.

### Conteúdo e fala

- itens cloze precisam ter exatamente uma lacuna, offsets coerentes, contexto mínimo, palavra-alvo e status `approved`, `validated` ou `literary` antes de entrar na sessão
- placeholders gerados automaticamente deixaram de ser criados; ausência de corpus válido resulta em ausência de card, não em frase inventada
- o pacote `contemporary-en-v1` é autoral, idempotente, versionado e inclui domínio, faixa instrucional, licença e competência
- o catálogo retomável `everyday-en-v3` preserva quatro contextos cotidianos dos 68 termos anteriores e cobre os ranks NGSL 1–500; os 24 itens legados fora dessa faixa permanecem para não remover conteúdo já entregue, totalizando 524 palavras/2.096 frases. Expansão só entra por checkpoint integralmente validado, sem colocar a LLM no caminho crítico da sessão
- o `card_id` continua sendo a identidade estável do scheduler por palavra, enquanto `sentence_id` identifica a variante exibida e registrada no evento; trocar o contexto não cria quatro agendas concorrentes para o mesmo vocabulário
- `generate_everyday_content.py` envia ao OpenCode somente palavra, classe gramatical e candidatos textuais; não envia dados do aluno, ferramentas, anexos, caminhos ou conteúdo de arquivos. A geração é opt-in, tem retries limitados, concorrência limitada, lock exclusivo e checkpoints atômicos
- `everyday_en_v3.manifest.json` vincula artefato, SHA-256, versão, idioma, data, contagens, cobertura contínua, modelo/prompts e licença. O loader falha fechado em ausência ou divergência do manifesto padrão; expansão futura deve separar e assinar packs antes de distribuição externa
- `validated` identifica conteúdo de autoria automatizada que passou pela segunda edição do modelo e pelos invariantes locais; não é apresentado como revisão humana
- literatura em domínio público continua disponível, marcada separadamente de inglês contemporâneo
- a prática de fala usa `MediaRecorder`, permite replay e revoga a URL em memória ao sair; upload existe somente para o ASR local após ação explícita, com limites de tipo/tamanho/duração/concorrência e retenção zero
- a fala persiste somente evidência pedagógica derivada (score, tentativa, uso do áudio-modelo e palavras esperadas a retomar); áudio e transcrição continuam descartados, e implantações não locais devem manter `speech` desligado até adicionar autenticação e autorização por usuário
- avaliação fonética real permanece uma integração futura: requer modelo especializado e calibração, pois ASR e medidas acústicas gerais não sustentam alegações sobre fonemas, tonicidade ou qualidade de pronúncia

- `pedagogical_observation` usa `pedagogy-event-v2`, declara a origem da evidência e pode apontar para o sentido lexical observado
- `student_profile_json` usa `student-profile-v2` e guarda sinais longitudinais, idioma de feedback, scaffolding, `pedagogical_state` e `pedagogical_metrics`
- `lesson_frame_json` usa `lesson-frame-v2` e guarda o objetivo adaptativo do turno atual (`learning_goal`, `expected_intent`, `primary_focus`, `lesson_stage`, `success_criteria`) e um bloco `diagnostics`
- `chat_lesson_history` guarda snapshots desse frame para analytics e replay pedagógico
- `learning_context` é a projeção compacta desse estado para modos de card (`Spec4` e `Lingvist`), incluindo sinais de retenção, pressão de review, pacing e melhor próximo modo
- `adaptive_learning_service.py` produz uma política por atividade (`practice`, `listening`, `speaking`, `chat`) e uma leitura honesta do currículo, separando meta de rank, lexicon disponível, conteúdo validado, recuperação independente e retenção
- `GET /api/v1/runtime/metrics` expõe contagem, média, máximo e percentis aproximados p50/p95 em buckets fixos para HTTP, OpenCode e WebSocket, sem conteúdo ou identificadores; reiniciar a API zera os contadores
- `GET /api/v1/users/{user_id}/export` devolve JSON versionado de perfil, placement, progresso, observações e conversas, com `no-store` e sem `password_hash`; a UI oferece o download ao lado de editar/excluir. A exclusão devolve contagens por conjunto removido
- testes E2E locais usam `scripts/e2e_local.sh`: projeto, rede, portas e volumes exclusivos; o Alembic roda em container one-shot antes do startup da API, e o trap sempre executa `down -v`
- `SpeechCapabilitiesResponse` declara `phoneme_scoring=false` e `prosody_scoring=false`; forced alignment/ASR geral não é tratado como avaliação especializada de pronúncia
- `course_capability_service.py` é o contrato de disponibilidade do curso: onboarding e API só aceitam idiomas com conteúdo local entregável, e cada meta mostra separadamente lista de frequência, exercícios locais e lacuna editorial
- a análise do Chat é persistida como sinal formativo de baixa confiança e nunca atualiza `learner_skill_state`; prática objetiva e reconhecimento local de fala continuam sendo as fontes de evidência de domínio
- a progressão lexical percorre a sequência ordenada de ranks com conteúdo entregável; ranks brutos sem exercício não bloqueiam a janela, mas permanecem visíveis como lacuna editorial
- `build_pedagogical_analytics_projection()` é a projeção read-side atual para analytics pedagógico; endpoint ou tabela dedicada ficam adiados até existir necessidade de consulta longitudinal mais pesada
- `GET /api/v1/users/summaries` é o read model agregado do onboarding: número de perfis não altera o total fixo de quatro consultas SQL
- `api/openapi.json` é o contrato versionado da API; `frontend/src/generated/api-schema.ts` é gerado por `openapi-typescript`, e gates backend/frontend recusam drift silencioso

## Pontos de acoplamento

- `docker-compose.yml` concentra muita responsabilidade operacional, mas publica apenas API/frontend em `127.0.0.1`; banco, TTS, ASR, LLM e LanguageTool permanecem nas redes internas
- Chat Coach depende de múltiplos serviços e configurações
- frontend mantém três experiências complementares: recuperação contextual, escuta/repetição guiada e produção livre no chat
- parte das features de analytics e progressão atravessa vários modelos e serviços
- o ambiente local de 8 GB de VRAM não deve manter múltiplos modelos médios sempre ativos sem necessidade
- ambiente híbrido Windows/WSL não deve compartilhar o mesmo `frontend/node_modules` entre installs Linux e execução via `node.exe`
- a efetividade pedagógica do Chat Coach agora já usa memória longitudinal entre sessões, métricas explícitas de estudo e projeção cross-mode para `Spec4`/`Lingvist`; o refinamento futuro passa mais por calibração de limiares do que por ausência de sinais

## Direção arquitetural desejada

1. Simplificar a documentação e o setup.
2. Reduzir acoplamento entre modos de treino.
3. Tornar regras de domínio mais explícitas.
4. Separar melhor código de produto, código experimental e snapshots históricos.
5. Manter contratos de componente, acessibilidade e regressão visual nos dois viewports físicos usados pelo produto.
6. Transformar sinais pedagógicos em métricas avaliáveis cada vez mais próximas de dados reais, mantendo datasets pequenos e estáveis para regressão.
7. Isolar futuramente a execução E2E em banco efêmero por padrão; a limpeza prefixada antes/depois protege o banco local atual, mas isolamento elimina resíduos mesmo sob encerramento abrupto do runner.
