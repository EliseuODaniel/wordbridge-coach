# WordBridge Coach

Aplicação local para treino de vocabulário com cards, cloze, repetição espaçada, áudio local e coaching com LLM.

## O que existe hoje

- backend FastAPI em `api/`
- frontend React + Vite em `frontend/`
- serviço TTS em `tts/`
- stack local via `docker-compose.yml`
- modos de uso no frontend: Prática contextual, Laboratório de fala e Chat Coach
- competências explícitas com descritores `can-do`, evidência longitudinal e estimativas instrucionais honestas
- conteúdo contemporâneo curado e versionado, com validação de proveniência e qualidade
- SM-2 em produção com FSRS 6 executado em modo sombra para comparação segura
- prática de fala com gravação/replay no navegador e transcrição opcional em ASR local, sem persistência do áudio
- Chat Coach real via OpenCode, com Muse Spark padrão e seleção rápida opcional; `llama.cpp` local permanece legado
- integração local com LanguageTool

## Documentação oficial

- [`AGENTS.md`](AGENTS.md)
- [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md)
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- [`docs/ROADMAP.md`](docs/ROADMAP.md)
- [`docs/DECISIONS.md`](docs/DECISIONS.md)
- [`docs/TESTING.md`](docs/TESTING.md)
- [`docs/LOCAL_LLM_SETUP.md`](docs/LOCAL_LLM_SETUP.md)
- [`docs/CODEX_SETUP.md`](docs/CODEX_SETUP.md)

O projeto se chamava `FillTheWord`, mas o escopo atual já é mais amplo do que treino de lacunas. O branding oficial passa a ser `WordBridge Coach`, enquanto alguns identificadores internos legados (`filltheword_*`) continuam por compatibilidade operacional.

## Quick start

Para customizar o ambiente local, use o template versionado:

```bash
cp .env.example .env
```

`.env` é local e não deve ser commitado. Para `staging` ou `production`, use `DEBUG=false`, `STRICT_CONFIG=true` e um `SECRET_KEY` gerado fora do repositório.

```bash
./scripts/quick_start.sh
```

Perfis opcionais:

```bash
./scripts/quick_start.sh --with-audio
./scripts/quick_start.sh --with-speech
./scripts/quick_start.sh --with-ai
./scripts/quick_start.sh --with-audio --with-speech
```

Serviços padrão:

- frontend: `http://localhost:3007`
- api: `http://localhost:8000`
- api docs: `http://localhost:8000/docs`

Serviços opcionais com `--with-audio`:

- tts: `http://localhost:8001/health`
- runtime Piper TTS em processo, com modelos sob demanda em `tts_models`

Serviços opcionais com `--with-speech`:

- Whisper `base` multilíngue via `whisper.cpp`, acessível somente pela API na rede interna do Compose
- ditado local no Chat Coach e comparação de clareza reconhecida no Laboratório de fala
- limite padrão de 30 segundos por gravação, sem salvar o áudio ou enviá-lo à nuvem

Serviços opcionais com `--with-ai`:

- LLM local principal em `http://localhost:8080`
- LanguageTool em `http://localhost:8010`

Fluxo manual equivalente:

```bash
docker compose up -d --build db api frontend
docker compose exec -T api alembic upgrade head
docker compose exec -T api python scripts/seed_data.py
```

O seed instala conteúdo, mas não cria usuários de teste. Em um banco descartável,
um perfil demonstrativo só é criado com a opção explícita `--with-demo-user`.

Para carregar os catálogos contemporâneos versionados depois das migrations:

```bash
docker compose exec -T api python scripts/seed_curated_content.py
```

PostgreSQL e os serviços opcionais ficam somente nas redes internas do Compose.
API e frontend são publicados exclusivamente em `127.0.0.1`; suas portas podem
ser alteradas quando houver colisão local:

```bash
WORDBRIDGE_API_PORT=18000 \
WORDBRIDGE_FRONTEND_PORT=13007 \
WORDBRIDGE_DOCKER_SUBNET=172.29.0.0/16 \
docker compose up -d --build db api frontend
```

Smoke local automatizado:

```bash
./scripts/smoke_local.sh
```

Esse smoke usa um projeto Compose temporário, roda migrations/seed, valida API/frontend, cria um perfil e carrega o primeiro card. Por padrão ele derruba a stack e remove os volumes temporários ao terminar.
Por padrão, ele usa portas e subnet próprios para não colidir com a stack principal já aberta para teste manual.

Playwright completo, também com banco e volumes descartáveis:

```bash
./scripts/e2e_local.sh
```

Backup/restore do banco local:

```bash
./scripts/db_backup.sh
./scripts/db_restore.sh --yes backups/wordbridge-YYYYMMDD-HHMMSS.dump
```

Os dumps ficam em `backups/`, ignorado pelo Git.

Fluxo manual com áudio local:

```bash
docker compose --profile audio up -d --build tts
docker compose --profile audio exec tts bash /app/scripts/download_piper_models.sh
docker compose --profile audio restart tts
docker compose --profile audio exec -T tts curl -fsS http://localhost:8001/health
```

O download é necessário apenas na primeira vez; as quatro vozes ficam no volume
Docker `tts_models`. O health retorna `503` enquanto nenhuma voz real estiver
instalada, em vez de declarar o serviço pronto sem conseguir gerar áudio. A voz
do idioma ativo permanece carregada para reduzir a latência das frases seguintes;
por padrão, a troca de idioma libera a voz anterior para limitar memória. Os limites
podem ser ajustados com `TTS_MAX_LOADED_VOICES` e `TTS_CPU_THREADS`.

O catálogo de traduções é local por padrão. Autofill por rede fica desligado;
habilitar um provedor externo exige alterar explicitamente as três opções
`LINGVIST_TRANSLATIONS_*` e aceitar que o texto ausente será enviado ao provedor.

Fluxo manual com stack padrão + áudio:

```bash
docker compose --profile audio up -d --build db api frontend tts
docker compose --profile audio exec api alembic upgrade head
docker compose --profile audio exec api python scripts/seed_data.py
```

Fluxo recomendado de fala completo (TTS + ASR):

```bash
./scripts/setup_whisper_model.sh
docker compose --profile audio --profile speech up -d --build db api frontend tts asr
curl -fsS http://localhost:8000/api/v1/speech/capabilities
```

O modelo multilíngue verificado ocupa cerca de 148 MB em `asr_models/`, que não
entra no Git. O contêiner ASR não publica porta no host, não acessa a internet,
usa filesystem somente leitura e recebe somente esse diretório de modelo como
bind mount. O navegador envia uma gravação apenas após ação explícita do aluno;
a API limita tamanho e concorrência e descarta os bytes ao terminar a requisição.

O feedback é apresentado como **clareza reconhecida**, não como “nota de
pronúncia”: Whisper indica quais palavras reconheceu, mas não diagnostica com
confiabilidade fonemas, tonicidade, ritmo ou prosódia.

Fluxo recomendado com OpenCode Muse Spark 1.2 gratuito:

```bash
WORDBRIDGE_OPENCODE_API_KEY_FILE=/caminho/absoluto/opencode.txt \
CHAT_LLM_PROVIDER=opencode \
CHAT_LLM_NETWORK_ENABLED=true \
CHAT_LLM_STRICT=true \
CHAT_OPENCODE_TIER=zen \
docker compose up -d --build db api frontend
```

Esse modo não exige o perfil `ai`, GPU, GGUF ou serviço `llama.cpp`. O mesmo Spark cuida da análise multidimensional do rascunho, sugestão fantasma, resposta da conversa e análise pós-turno. A API monta somente o arquivo da credencial, como leitura, e envia ao OpenCode apenas o texto recente do chat e o contexto pedagógico textual gerado pela própria aplicação. Nenhuma ferramenta, anexo, caminho ou conteúdo de arquivo é incluído no payload. Consulte [`docs/LOCAL_LLM_SETUP.md`](docs/LOCAL_LLM_SETUP.md) antes de usar dados sensíveis: o modelo Contributor Free permite uso de prompts e respostas no treinamento da Meta.

Fluxo legado com IA local:

```bash
CHAT_LLM_PROVIDER=llamacpp \
CHAT_LLM_STRICT=true \
docker compose --profile ai up -d --build
docker compose --profile ai exec api alembic upgrade head
docker compose --profile ai exec api python scripts/seed_data.py
```

Para áudio e IA local juntos:

```bash
CHAT_LLM_PROVIDER=llamacpp CHAT_LLM_STRICT=true docker compose --profile audio --profile ai up -d --build
docker compose --profile audio --profile ai exec api alembic upgrade head
docker compose --profile audio --profile ai exec api python scripts/seed_data.py
```

## Checks locais do frontend

Em ambiente hibrido Windows/WSL, o caminho suportado para `lint`, `typecheck` e `build` e:

```bash
./scripts/frontend_tooling.sh check
```

Isso evita corromper `frontend/node_modules` ao misturar installs Linux e execucao via `node.exe` do Windows.

O bundle de produção do frontend agora usa rotas relativas para API e TTS (`/api` e `/api/tts`), então o mesmo artefato funciona atrás do Nginx local sem embutir `localhost` no build.

Quando rodar o Vite manualmente dentro de `frontend/`, o proxy de desenvolvimento usa por padrão `http://localhost:8000` para a API e `http://localhost:8001` para TTS. Para apontar para outros targets sem mudar o bundle:

```bash
WORDBRIDGE_API_PROXY_TARGET=http://localhost:8000 WORDBRIDGE_TTS_PROXY_TARGET=http://localhost:8001 npm run dev
```

O stack padrão deve subir sem TTS, ASR e IA. Os perfis `audio`, `speech` e `ai` continuam opcionais para preservar recursos e impedir tráfego externo sem consentimento. No stack padrão, o Chat Coach usa o provider mock; para LLM real, prefira o OpenCode opt-in acima. O perfil `ai` com `CHAT_LLM_PROVIDER=llamacpp` continua disponível para operação estritamente local.

O perfil `audio` usa Piper TTS 1.7 pela API Python, sem criar um processo por frase.
Coqui/Torch não fazem parte da imagem local suportada nesta fase. O Kokoro 82M foi
medido no hardware de referência, mas não foi adotado: consumiu muito mais memória
e teve latência maior para as frases curtas deste produto.

A imagem base da API não instala Argos Translate por padrão. Para testar tradução offline com Argos, use:

```bash
INSTALL_ARGOS=true docker compose up -d --build db api frontend
```

## Estrutura principal

```text
wordbridge-coach/
├── api/
├── frontend/
├── tts/
├── docs/
├── scripts/
├── tests/
├── docker-compose.yml
└── AGENTS.md
```

## Situação atual

O produto já funciona como um treinador local multimodal de vocabulário. A base funcional existe e a documentação oficial foi consolidada para reduzir drift e duplicação.
