# LLM Setup: OpenCode e runtime local

## Contrato atual

O stack padrão usa `CHAT_LLM_PROVIDER=mock`: não abre conexão com provedores externos e não exige GPU. O provider real recomendado para o Chat Coach é o OpenCode Muse Spark 1.2, habilitado explicitamente no stack `db/api/frontend`. O perfil `ai` com `llama.cpp` permanece como alternativa local legada.

## OpenCode Muse Spark 1.2

### Modelo selecionado

- primário validado em 2026-08-24: OpenCode Zen, `muse-spark-1.2-contributor-free`, endpoint `https://opencode.ai/zen/v1/responses`
- alternativa Go testada: `muse-spark-1.2-contributor` respondeu `403` porque o workspace não concedeu o opt-in exigido; por isso não aparece no seletor atual
- alternativa rápida aprovada apenas para conversa: OpenCode Zen `x-preview-f-free` (Ox Alpha Free), por Chat Completions
- a allowlist interna fixa endpoint, tier, protocolo e papel permitido; não há URL ou modelo arbitrário
- o fallback Zen → Go não é automático, evitando consumo de uma assinatura paga sem uma decisão explícita do operador

O provider usa Responses API com streaming SSE e JSON Schema para toda a tutoria generativa: análise multidimensional do rascunho, sugestão fantasma, resposta conversacional e análise pós-turno. Como o Muse pode consumir mais de 2.048 tokens internos antes de produzir texto, o adaptador reserva 4.096 tokens de saída, que também é o teto atual.

### Seleção e benchmark rápido

O modal consulta apenas perfis compatíveis com o provider ativo. No OpenCode, o Muse é padrão para conversa e análise lateral. O Ox pode ser escolhido para conversa; salvar reconecta o WebSocket atual. A análise lateral continua no Muse porque o Ox ignorou o JSON Schema no teste real.

Medição exploratória de 2026-08-24, uma requisição curta por candidato na mesma rede (latência total, não benchmark estatístico):

| Modelo | Resultado | Latência observada | Decisão |
|---|---|---:|---|
| Muse Spark 1.2 Contributor Free | conversa boa + schema estruturado válido | ~11,4 s sem streaming | padrão de conversa e análise |
| Ox Alpha Free | conversa boa; ignorou schema estruturado | ~6,1 s | opção rápida só no chat |
| Nemotron 3.5 Lightning Free | schema válido, mas lento | ~37,8 s | não exibir |
| Hy3 Free | consumiu o orçamento em raciocínio | ~12,6 s | não exibir |
| MiMo-V2.5 Free | HTTP 429 | indisponível no teste | não exibir |
| Muse Spark 1.2 Contributor (Go) | HTTP 403 por falta de opt-in | ~0,5 s até erro | não exibir |

Os modelos gratuitos e suas condições podem mudar; a lista deve ser revalidada antes de ampliar a allowlist. Consulte os catálogos oficiais [Zen](https://opencode.ai/docs/zen/) e [Go](https://opencode.ai/docs/go/).

Saídas estruturadas têm no máximo duas tentativas. A única repetição aceita cobre timeout, falha de rede, HTTP 408/429/5xx, resposta `incomplete` ou conteúdo/schema inválido; autenticação, permissão e demais erros 4xx falham imediatamente. Streaming parcial nunca é misturado com resposta mock.

A microavaliação do Spark retorna em uma única chamada gramática, ortografia, sintaxe, naturalidade, alinhamento com a aula, até três problemas concretos, dica cognitiva, pergunta metacognitiva, incentivo, rewrite e sugestão fantasma. As cinco barras usam os scores reais do schema; sintaxe não é mais um `100` fixo. O frontend mantém no máximo uma análise em voo e substitui a fila pelo rascunho mais recente; o autocomplete reaproveita o resultado cacheado. Ao enviar, timers pendentes são limpos e a API cancela a análise efêmera em voo para priorizar a resposta da tutora. Isso evita repetir o antigo padrão de uma chamada por tecla ou deixar o turno preso atrás do feedback lateral.

### Fronteira de dados e privacidade

O modelo remoto não recebe ferramentas nem possui um canal para consultar o computador. O payload contém somente:

- modelo fixo
- mensagens textuais allowlisted com papel `system`, `user` ou `assistant`
- limite de saída
- schema JSON pedagógico, quando aplicável
- `store=false`

Campos extras, `tools`, tool calls, anexos, caminhos e configurações arbitrárias são descartados pelo adaptador. O contexto é limitado a 50.000 caracteres. A chave é usada apenas no header de autenticação e não entra no prompt.

Essa fronteira impede acesso técnico aos arquivos, mas não torna o chat local: o texto digitado e o contexto pedagógico textual são transmitidos ao OpenCode. A política publicada do `Muse Spark 1.2 Contributor Free` permite que prompts e conclusões sejam usados para treinar futuros modelos da Meta. Portanto, não envie informação pessoal, confidencial ou regulada. `store=false` reduz armazenamento pelo contrato da API, mas não substitui a política do provedor.

### Subida segura com Docker Compose

Mantenha a chave fora de `.env` e do repositório. Informe somente o caminho absoluto do arquivo no host:

```bash
WORDBRIDGE_OPENCODE_API_KEY_FILE=/caminho/absoluto/opencode.txt \
CHAT_LLM_PROVIDER=opencode \
CHAT_LLM_NETWORK_ENABLED=true \
CHAT_LLM_STRICT=true \
CHAT_OPENCODE_TIER=zen \
docker compose up -d --build db api frontend
```

O Compose monta esse único arquivo em `/run/secrets/opencode_api_key`, somente leitura. Sem a chave, ou com `CHAT_LLM_NETWORK_ENABLED=false`, o modo não estrito volta ao mock. Para homologação, use `CHAT_LLM_STRICT=true` para tornar falhas de credencial/transporte explícitas.

O perfil Go não é oferecido enquanto o workspace não tiver o opt-in exigido. Um
novo teste de acesso deve preceder qualquer inclusão futura no catálogo da UI.

### Gate sem rede

```bash
cd api
PYTHONPATH=. .venv/bin/python -m pytest -q \
  tests/test_opencode_provider.py \
  tests/test_llm_factory_llamacpp_strict.py \
  tests/test_config_runtime.py
```

Os testes inspecionam o corpo HTTP e falham se metadados de arquivo, ferramentas ou configuração não allowlisted chegarem ao payload.

## Runtime local legado

Baseline validado em 2026-08-14:

- NVIDIA GeForce RTX 4070 Laptop GPU, 8 GB de VRAM
- Intel Core i9-14900HX, 32 threads
- 16 GB de RAM
- `llama.cpp` CUDA via `ghcr.io/ggml-org/llama.cpp:server-cuda`
- Qwen3.5 9B Q4_K_S como modelo principal

O serviço principal usa um único slot, flash attention e 4.096 tokens de contexto. Os modelos legados menores ficam nos perfis explícitos `fastchat`/`optional-llm`; eles não sobem junto com `ai`, porque três servidores simultâneos excedem a VRAM disponível.

## Diretório de modelos

Por padrão, o compose monta `./llm_models`. Para manter GGUFs fora do repositório, defina um caminho absoluto:

```dotenv
WORDBRIDGE_MODELS_PATH=/home/edann/models/wordbridge-coach
```

O diretório precisa conter `model.gguf` ou um link relativo cujo destino esteja dentro do mesmo diretório montado. Um link para fora do bind mount fica quebrado no container.

## Download

O script baixa por padrão o Qwen3.5 9B Q4_K_S e aceita diretório alternativo:

```bash
./scripts/download_model.sh
./scripts/download_model.sh unsloth/Qwen3.5-9B-GGUF /home/edann/models/wordbridge-coach
```

O script suporta GGUF dividido em múltiplos arquivos e cria `model.gguf` apontando para a primeira parte.

## Subida

Stack leve:

```bash
docker compose up -d
```

LLM local real, sem iniciar os modelos opcionais:

```bash
CHAT_LLM_PROVIDER=llamacpp CHAT_LLM_STRICT=true docker compose --profile ai up -d --build
```

Verificação:

```bash
docker compose ps
docker compose logs llm
curl -fsS http://127.0.0.1:8080/health
```

## Benchmark da aplicação

Com `llm` saudável:

```bash
cd api
PYTHONPATH=. .venv/bin/python scripts/evaluate_local_llm_candidates.py \
  --runs 2 --summary-only --json-output /tmp/wordbridge-llm-eval.json
```

O benchmark usa os prompts reais de chat, autocomplete, microavaliação e análise do professor em nove cenários por rodada. Ele mede latência/tokens por segundo, valida os schemas Pydantic e verifica idioma do feedback, erros semânticos, falsos positivos, duplicatas, resistência a prompt injection e ausência de correção proativa no chat. O relatório JSON preserva todas as respostas para análise qualitativa; retorno zero continua sendo um gate deliberadamente estrito.

Resultado comparativo bruto em duas repetições por modelo, antes do hardening de prompts e normalização desta mudança:

| Modelo | VRAM usada após carga | Geração | Gate completo | Decisão |
|---|---:|---:|---:|---|
| Qwen2.5 7B Q4_K_M | ~5,3 GB | ~40–42 tok/s | 2/18 | substituir |
| Qwen3.5 4B Q4_K_M | ~3,6 GB | ~54–58 tok/s | 4/18 | rejeitar: qualidade insuficiente |
| Ministral 3 8B Q4_K_M | ~6,1 GB | ~36 tok/s | 6/18; 8/18 contratos | rejeitar: JSON/verbosidade instáveis |
| Qwen3.5 9B Q4_K_S | ~5,6 GB | ~35–36 tok/s | 9/18; 18/18 contratos | promover: melhor qualidade global |

O placar estrito não é uma média de qualidade: cada cenário só passa se todos os checks passarem. A inspeção das respostas mostrou que o Qwen3.5 9B foi o único candidato a melhorar consistentemente português, presente perfeito, expressões de idade e concordância em espanhol mantendo todos os contratos válidos. Parte das nove falhas iniciais era do próprio avaliador — ele rejeitava um destaque exato como `Yesterday I go` por esperar apenas `go` —, corrigido antes da rodada final.

Após o hardening, a rodada de aceitação passou 8/9 diretamente. A única saída restante descrevia uma frase correta como uma melhoria opcional, não como erro; a normalização de borda rejeitou essa contradição e o replay dos mesmos nove payloads passou 9/9. O chat, cuja instrução conflitante também foi removida, passou ainda em três repetições consecutivas isoladas. Os 9/9 contratos JSON permaneceram válidos.

O runtime usa `--reasoning off`, que é a opção atual do `llama.cpp` para evitar raciocínio oculto em tarefas curtas. O Qwen3.5 9B deixa cerca de 2,5 GB de margem na GPU e mantém latência de chat interativa, embora análises estruturadas grandes sejam mais lentas que no 4B. Por isso, o 9B atende melhor ao objetivo pedagógico; o 4B só seria preferível se latência ou memória fossem prioritárias sobre qualidade.

## Fontes

Fontes primárias consultadas:

- [Qwen3.5-9B model card](https://huggingface.co/Qwen/Qwen3.5-9B)
- [Qwen3.5-4B model card](https://huggingface.co/Qwen/Qwen3.5-4B)
- [Ministral 3 8B GGUF model card](https://huggingface.co/mistralai/Ministral-3-8B-Instruct-2512-GGUF)
- [Phi-4 Mini model card](https://huggingface.co/microsoft/Phi-4-mini-instruct)
- [Quantização Qwen3.5 9B usada](https://huggingface.co/unsloth/Qwen3.5-9B-GGUF)
- [llama.cpp server documentation](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)
- [llama.cpp schema-constrained output example](https://github.com/ggml-org/llama.cpp/blob/master/examples/json_schema_pydantic_example.py)
- [OpenCode Zen: endpoints, modelos, preço e privacidade](https://opencode.ai/docs/zen/)
- [OpenCode Go: modelos e endpoints](https://opencode.ai/docs/go/)
