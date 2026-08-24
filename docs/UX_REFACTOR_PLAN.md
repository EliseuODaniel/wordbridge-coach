# UX Refactor Plan — WordBridge Coach

Data de criação: 2026-08-23
Status: planejado, aguardando implementação
Audiência: qualquer LLM ou pessoa desenvolvedora **sem contexto prévio** do projeto. Este documento é autocontido: ele explica o produto, mapeia a UI atual, lista os problemas encontrados com evidências (arquivo:linha) e define um plano de implementação em fatias pequenas e verificáveis.

## Como usar este documento

1. Leia as seções 1–3 para entender o produto, o mapa da UI e o diagnóstico.
2. Implemente o plano da seção 5 **fase por fase, fatia por fatia**, na ordem em que aparecem. Cada fatia é independentemente validável e não deve ser misturada com outras.
3. Antes de cada fatia, releia os invariantes da seção 6 e os contratos de E2E da seção 2.4.
4. Ao concluir cada fase, marque os checkboxes da seção 8 e sincronize `docs/ROADMAP.md` (Fase 11).
5. Se uma fatia revelar que uma premissa deste plano está errada, corrija este documento na mesma alteração.

Regras fixas de implementação (vêm do `AGENTS.md` da raiz e de `frontend/AGENTS.md`):

- Mudanças pequenas, testáveis e reversíveis. Uma fatia por commit/PR.
- **Não adicionar dependências novas** sem justificativa explícita registrada em `docs/DECISIONS.md`.
- Não reintroduzir `react-router-dom` — ele foi removido deliberadamente em 2026-08-14 por não ter consumidor.
- Preservar comportamento observável, contratos de API/WebSocket e seletores de E2E, salvo quando a própria fatia alterar o spec correspondente na mesma mudança.
- Validação padrão de cada fatia: `cd frontend && npm run check` (lint + typecheck + build). Fatias que tocam telas de sessão também rodam os specs Playwright focais (seção 5.0).

---

## 1. Orientação rápida do produto e do repositório

### 1.1 O que é o produto

WordBridge Coach é uma **aplicação local** de estudo de idiomas (vocabulário + conversação) que roda via Docker Compose na máquina do usuário. Stack: PostgreSQL + API FastAPI (`api/`) + frontend React 18/TypeScript/Vite/TailwindCSS (`frontend/`) + serviços opcionais de TTS (perfil `audio`) e LLM local (perfil `ai`). Não há autenticação: o usuário escolhe um "perfil" local na entrada.

### 1.2 Como rodar

```bash
./scripts/quick_start.sh            # stack padrão: db + api + frontend
# frontend: http://localhost:3007   api: http://localhost:8000
```

Perfis opcionais (`--with-audio`, `--with-ai`) não são necessários para o trabalho de UX. O Chat Coach funciona com provider `mock` no stack padrão.

### 1.3 Estrutura do frontend

```
frontend/src/
  App.tsx                  # shell: escolhe tela por estado (sem router)
  main.tsx                 # bootstrap React, sem provider de i18n
  index.css                # design system em @layer components/base
  App.css                  # redundante: só faz @import './index.css'
  components/              # 49 arquivos; telas + hooks + primitivos
  services/                # axios clients por domínio, chatWs.ts, audio.ts, stats.ts
```

Não há testes unitários no frontend; a regressão é coberta por **Playwright E2E** em `tests/e2e/tests/` (Chromium, contra o stack padrão em `http://127.0.0.1:3007`).

### 1.4 Comandos de validação

```bash
cd frontend && npm run check          # lint + typecheck + build (porta de entrada de toda fatia)
./scripts/frontend_tooling.sh check   # alternativa Dockerizada (ambiente híbrido Windows/WSL)

# E2E focal (stack padrão precisa estar no ar em :3007):
cd tests/e2e && BASE_URL=http://127.0.0.1:3007 npx playwright test tests/<spec>.spec.ts --project=chromium

# Smoke completo (build + migrations + seed + health + primeiro card):
./scripts/smoke_local.sh
```

Specs E2E existentes: `smoke`, `user-profile`, `study-session`, `lingvist-session`, `chat-coach`, `mode-switch`, `insights`.

---

## 2. Mapa da UI atual

### 2.1 Telas e composição

| Tela | Arquivo principal | Hook de coordenação | Filhos principais |
|---|---|---|---|
| Seleção de perfil | `components/UserSelection.tsx` | `useUserSelection.ts` | `ProfileCard`, `UserProfileCreateForm`, `UserProfileEditModal`, `ConfirmDialog`, `ModePicker`, `AppBrand` |
| Estudo (Spec4, "Revisão guiada") | `components/StudySession.tsx` | `useStudySession.ts` | `SessionHeader`, `SessionCounter`, `CardDisplay`, `AnswerInput`, `FeedbackMessage`, `InsightsSection` (4 gráficos), `LearningContextPanel`, `CompetencyPanel`, `ContentContextBadges` |
| Cloze adaptativo (Lingvist) | `components/LingvistSession.tsx` | `useLingvistSession.ts` | `SessionHeader`, `InlineGapInput`, `HintPanel`, `SpeakingPractice`, mesma sidebar do Spec4 + painel de traduções |
| Chat Coach | `components/ChatCoachSession.tsx` | `useChatCoachSession.ts` | `ChatCoachHeader` (usa `SessionHeader`), `ChatCoachMessagePane`, `ChatCoachComposer`, `AnalysisPanel` (+`AnalysisDisclosure`), `LLMSettingsPanel`, `ChatCoachLoading` |

Navegação: `App.tsx` escolhe a tela por estado (`selectedUserId` + `trainingMode`). Modo inicial vem de `?mode=` na URL, depois `localStorage.preferredTrainingMode`, default `spec4`. O usuário selecionado **não** persiste entre reloads.

### 2.2 Design system atual

Definido em `tailwind.config.js` (paletas `gray`/`primary`/`success`/`warning`/`error`/`info`, sombras `panel`/`glow`) e em `index.css` via `@layer components`:

- superfícies: `surface-panel`, `surface-card`, `surface-soft`, `card`
- ações: `btn` + `btn-primary`/`btn-secondary`/`btn-success`/`btn-error`, `icon-button`
- utilidades: `status-pill`, `eyebrow`, `input`, `app-frame` (fundo com gradientes), `page-grid`
- tema escuro fixo (`color-scheme: dark`), foco visível global, `prefers-reduced-motion` respeitado, alvos de toque `min-h-44px`

Existe uma **segunda geração visual** herdada, fora desse sistema, nos componentes antigos de insights e configuração (ver UX-B1).

### 2.3 Fluxos comportamentais relevantes

- **Spec4**: carrega card → usuário digita resposta → `Enter` confere → se correto, avanço automático em 1500 ms (`useStudySession.ts:154-160`); se errado, dicas progressivas no `FeedbackMessage` (tentativas 1–4+). Após a primeira interação do usuário na página, o áudio da frase toca automaticamente a cada novo card (`useStudySession.ts:244-258`). Falha de carga: 3 tentativas com backoff e depois `currentCard = null` (`useStudySession.ts:135-151`).
- **Lingvist**: input inline na lacuna com **auto-submit ao casar a resposta** (`InlineGapInput.tsx:59-80`); a cada erro sobe o `hintLevel` (até 6 níveis de pistas). Ao acertar, o input trava e o áudio da frase toca até o fim antes de carregar o próximo card (`useLingvistSession.ts:154-202`).
- **Chat Coach**: WebSocket por conversa. Durante a digitação: `draft_update` debounced 600 ms e autocomplete 1200 ms (`useChatCoachSession.ts:291-306`). Envio: streaming do assistente; `teacher_analysis` chega depois do turno. **Toda entrada no modo cria uma conversa nova** (`chatCoachSessionTransport.ts:14-26`); a API já expõe `chatApi.listConversations`, `getConversationMessages` e `deleteConversation` (`services/apiChat.ts:159-185`), mas não existe UI de histórico.
- **Seleção de perfil**: lista de perfis + formulário de criação. Há um handler de teclado global no `<main>` que intercepta setas e Enter (`UserSelection.tsx:60`, `useUserSelection.ts:220-241`).

### 2.4 Contratos de E2E (não quebrar)

Os specs Playwright dependem destes `data-testid`:

```
answer-input, answer-submit, audio-word-button, audio-sentence-button,
card-sentence, current-word, feedback, frequency-chart, grammar-hint,
insights-container, insights-section, learning-context-panel,
lingvist-inline-input, loading, mode-picker-spec4, mode-picker-lingvist,
profile-card, profile-create-name, profile-create-start,
profile-goal-{100,500,1500,5000}, profile-goal-options, profile-goal-description,
profile-native-lang, profile-target-en, profile-target-fr,
progress-chart, recent-performance, session-counter, study-card,
study-container, theme-performance,
chat-coach-layout, chat-coach-conversation, chat-coach-feedback, chat-coach-composer
```

E destes **textos/roles exatos**:

```
'WordBridge', 'language coach'                      (smoke — tagline do AppBrand)
'Vocabulário, contexto e conversação em uma experiência local'
'Continuar estudando'
'Idioma que quero aprender'
'Pistas', 'Tamanho', 'Primeira letra', 'Resposta'   (HintPanel, exact: true)
'Coach memory', 'Feedback: Portuguese'              (AnalysisPanel)
placeholder 'Escreva sua mensagem…'                 (ChatCoachComposer)
getByRole('complementary')                          (aside das sessões)
```

**Regra:** quem alterar um desses textos/seletores deve atualizar o spec correspondente na mesma fatia. Nunca em fatias separadas.

---

## 3. Diagnóstico UX (inventário com evidências)

Convenção de severidade: **A** = quebra confiança ou bloqueia uso; **B** = fricção clara e recorrente; **C** = polimento.

### 3.1 Honestidade visual e dados

- **UX-A1 (A) — Barra quebrada no `ThemeClusterMap`.** O trilho e o preenchimento da barra usam a mesma cor via `getAccuracyColor`, então toda barra parece 100% cheia; a acurácia só existe como texto. O rodapé do componente descreve "círculos maiores e cores vermelhas" que **não existem** na UI (vestígio de outra versão). A legenda cobre 3 faixas, mas o código usa 4 cores.
- **UX-A2 (A) — Curva sintética apresentada como dado real em `WordFrequencyInsight`.** A curva de cobertura vem de `baseCurvePoints` hardcoded (5%→99%); só o ponto da palavra é real. O denominador "top X%" é fixo em 10.000. A prop `userId` é declarada e ignorada.
- **UX-A3 (B) — `RecentPerformanceChart` sem escala.** A sparkline é normalizada pelo máximo do período, então a linha sempre encosta no topo independentemente do desempenho. Com exatamente 1 resposta, `length - 1 = 0` gera `NaN` no `path` do SVG.
- **UX-A4 (B) — `ProgressOverTimeChart` com eixo duplo enganoso.** Os labels 0/50/100 valem só para accuracy, mas a linha de vocabulário é normalizada pelo máximo do período na mesma altura — duas escalas sem indicação. Sem datas no eixo X. Divisão por zero com 1 dia de dados. Barra final usa `vocabulary_growth/100` como denominador arbitrário.
- **UX-A5 (B) — `ScoreBar` (composer do chat) sem semântica.** Número sem unidade ("75" o quê?), cor como único canal de qualidade, sem `role="progressbar"`/`aria-valuenow`, thresholds 80/60/40 hardcoded e paleta `green/yellow/orange/red` fora do design system.

### 3.2 Idioma e copy

- **UX-B1 (A) — Cinco componentes 100% em inglês** numa UI `lang="pt-BR"`: `WordFrequencyInsight`, `RecentPerformanceChart`, `ThemeClusterMap`, `ProgressOverTimeChart` (incluindo mensagens de erro e estados vazios) e `LLMSettingsPanel` ("LLM Settings", "Save Preferences", dicas).
- **UX-B2 (B) — Strings em inglês espalhadas:** tagline "language coach" (`AppBrand.tsx`, travada pelo spec `smoke`); "(Tab to accept)" (`ChatCoachComposer.tsx:51`); `title`/`aria-label` "Play word pronunciation"/"Play full sentence"/"Loading..." (`CardDisplay.tsx:116-154`); `title="Memory stage: ..."` (`CardDisplay.tsx:80`).
- **UX-B3 (B) — Jargão cru do backend na UI:** `domain`/`register`/`quality_status`/`content_version` em `ContentContextBadges`; nomes de temas em `WordThemeBadge`; tiers e VRAM de modelos em `LLMSettingsPanel`. Mesmo a camada nova em PT vira bilíngue na prática.
- **UX-B4 (C) — Nomes de idioma no idioma original** ("English", "Français") em vez de em PT ("Inglês", "Francês") em `userSelectionConfig.ts`, `UserProfileCreateForm` e `UserProfileEditModal`.
- **UX-B5 (C) — "PT" informal** no `HintPanel` ("Palavra em PT", `HintPanel.tsx:98,106`) vs. "Português" em outras telas.

### 3.3 Estados de carregamento, erro e vazio

- **UX-C1 (A) — StudySession não tem estado de erro.** Após 3 tentativas de carga, o hook devolve `currentCard = null` sem mensagem (`useStudySession.ts:135-151`) e a tela mostra "Nenhuma atividade disponível agora." **sem botão de retry** (`StudySession.tsx:93-103`). Falha de rede e "acabaram os cards" são indistinguíveis. O modo Lingvist já tem o padrão correto (mensagem + "Tentar novamente", `LingvistSession.tsx:171-186`) — usar como referência.
- **UX-C2 (A) — Erro de rede finge ser resposta errada.** No Spec4, falha no submit vira um feedback sintético `correct: false` com `correct_answer: "Error 500: ..."` (`useStudySession.ts:222-228`), renderizado como "Ainda não" no `FeedbackMessage` — o usuário é penalizado visualmente por uma falha da infraestrutura.
- **UX-C3 (B) — API offline é invisível.** O health check do `App.tsx:31-43` só escreve no console. Com a API fora, o usuário descobre por erros esparsos ou spinners eternos.
- **UX-C4 (B) — Falhas silenciosas:** `WordThemeBadge` falha com `console.warn` e some (retorna `null` no loading → **layout shift** quando os temas chegam); áudio no StudySession só loga (`useStudySession.ts:51-62`); stats/settings só logam (`useStudySession.ts:64-90`).
- **UX-C5 (B) — Loading inconsistente:** skeleton (perfis, charts) × spinner solto × `null` silencioso, sem padrão.
- **UX-C6 (C) — Sem `role="alert"`/`aria-live`:** erros de formulário, sucesso do `LLMSettingsPanel` (some sozinho em 3 s), `ChatCoachLoading` sem `role="status"`.
- **UX-C7 (C) — Erros dos charts sem retry:** mapeiam status HTTP, mas não oferecem ação.

### 3.4 Ritmo e controle da sessão

- **UX-D1 (A) — Avanço automático invisível no Spec4.** Após acertar, o próximo card chega em 1500 ms (`useStudySession.ts:154-160`) sem indicador, sem botão "avançar agora" e sem como pausar — o feedback positivo (e a data da próxima revisão) some antes de ser lido.
- **UX-D2 (A) — Lingvist trava o input até o fim do áudio.** No acerto, o usuário espera o áudio inteiro da frase antes do próximo card, sem botão "pular" (`useLingvistSession.ts:154-202`).
- **UX-D3 (B) — Auto-play de áudio sem affordance** no Spec4 (toca sozinho após primeira interação; só o Lingvist mostra a pill "reproduzindo áudio", `LingvistSession.tsx:124`).
- **UX-D4 (B) — Sessão sem encerramento.** Loop infinito de cards; `SessionCounter` mostra meta diária, mas atingi-la não gera nenhum reconhecimento nem sugestão de próximo passo (o `learning_context.recommended_mode` já existe na API e poderia embasar isso).
- **UX-D5 (C) — `AudioAfterCorrect.tsx` é código morto** (nenhum import fora do próprio arquivo) com efeitos colaterais: timeout fixo de 3 s e `audioService.clearCache()` global no unmount.

### 3.5 Navegação e arquitetura de informação

- **UX-E1 (A) — Histórico de conversas inacessível.** Cada entrada no Chat Coach cria uma conversa nova (`chatCoachSessionTransport.ts:14-26`); a API já lista/carrega/exclui conversas (`apiChat.ts:159-185`), mas não há UI — o usuário nunca revisita o que disse.
- **UX-E2 (B) — Botão de saída ambíguo "Perfis"** (`SessionHeader.tsx:39-42`) — não comunica que sai da sessão para a seleção de perfil.
- **UX-E3 (B) — Insights só existem no Spec4** (`InsightsSection` é renderizado apenas em `StudySession.tsx:105-112`). Lingvist e Chat Coach não expõem progresso.
- **UX-E4 (C) — Reload perde o usuário** (só o modo persiste). Não há retomada rápida do último perfil.
- **UX-E5 (C) — Troca de modo não avisa sobre estado pendente** (rascunho não enviado no chat, timers ativos nas sessões).

### 3.6 Acessibilidade

- **UX-F1 (A) — Modais inconsistentes entre si.** `ConfirmDialog` tem ESC, overlay e ARIA (referência boa), mas reseta `body.style.overflow = 'unset'` em vez de restaurar o valor anterior; `UserProfileEditModal` não tem ESC nem overlay-click; `LLMSettingsPanel` não tem nada (sem `role="dialog"`, botão "×" sem `aria-label`, labels sem `htmlFor`). **Nenhum tem focus trap ou foco inicial.**
- **UX-F2 (A) — Teclado global vaza para formulários.** As setas/Enter interceptados no `<main>` da seleção de perfil (`useUserSelection.ts:220-241`) disparam inclusive quando o foco está no campo de nome do formulário de criação: setas sofrem `preventDefault` e Enter pode iniciar um perfil focado em vez de submeter o formulário. Além disso o "foco" é só visual (`isFocused`); o foco DOM real não acompanha.
- **UX-F3 (B) — Gráficos SVG sem acessibilidade:** nenhum tem `role="img"`, `aria-label` ou alternativa textual.
- **UX-F4 (B) — Cor como único canal:** `ScoreBar`, `ThemeClusterMap` (agravado pelo bug UX-A1), setas ↑/↓ de tendência, e as 6 cores do `HintPanel` sem legenda.
- **UX-F5 (B) — Tipografia miúda e conteúdo truncado:** rótulos em `text-[10px]`/`text-[11px]`; `truncate` cortando justamente o conteúdo principal (traduções no `HintPanel.tsx:99,107`; meta dos disclosures; nome da competência).
- **UX-F6 (C) — `title=` nativo** redundante com `aria-label` (`CardDisplay`) ou como única explicação (não acessível por teclado/touch).
- **UX-F7 (C) — Spinners sem anúncio** (`ChatCoachLoading` sem `role="status"`; spinners sem texto `sr-only`).

### 3.7 Interação e detalhes

- **UX-G1 (B) — Ghost suggestion desalinhado:** o overlay do composer renderiza `draftText + ghost` em linha única absoluta (`ChatCoachComposer.tsx:46-56`); quando o rascunho quebra linha, o texto fantasma não acompanha a posição real do cursor.
- **UX-G2 (B) — Feedback do chat some no mobile:** em `<details>` fechado por padrão (`ChatCoachSession.tsx:97-100`) — o principal valor pedagógico do modo fica escondido.
- **UX-G3 (B) — `SpeakingPractice` sem feedback de gravação:** sem cronômetro, sem indicador pulsante, sem `aria-live`; e a instrução "Compare com o áudio-modelo" é órfã — o áudio-modelo não está no componente.
- **UX-G4 (C) — Auto-submit do `InlineGapInput`** não deixa revisar antes de enviar (comportamento intencional do modo; manter, mas documentar e garantir que o lock impede submit duplo).
- **UX-G5 (C) — Magic numbers de negócio na UI:** `dailyNewLimit = 15` default em `SessionCounter`; `buildProfileStats` mapeia `accuracy_today` para o campo exibido como "precisão" geral (`userSelectionConfig.ts`).
- **UX-G6 (C) — Densidade do `SessionCounter` em mobile:** 5 métricas com divisores `divide-x` que só existem em `sm:`.

### 3.8 Higiene técnica com impacto em UX

- **UX-H1 (B) — `console.log` de produção com emojis e dados do usuário:** respostas digitadas logadas em `useStudySession.ts:168-172`, `useLingvistSession.ts:145-152`, `InlineGapInput.tsx:73-77,86`; `teacher_analysis` inteira logada em `useChatCoachSession.ts:214-221`; ciclo de vida em `App.tsx:35-38`.
- **UX-H2 (C) — Vestígios:** `App.css` redundante (só reimporta `index.css`); prop `showAll` "for debugging" em `HintPanel.tsx:10`; bloco `sr-only` de debug em `LingvistSession.tsx:164-168` (DEV-only, decidir se permanece).

---

## 4. Estado-alvo e princípios

### 4.1 Princípios

1. **Uma geração visual só.** Todos os componentes usam o design system (`surface-*`, `btn`, `status-pill`, paleta do `tailwind.config.js`). Componentes legados fora do sistema são migrados, não remendados.
2. **PT-BR consistente no chrome da UI.** Conteúdo de estudo permanece no idioma-alvo do usuário; chrome (botões, estados, gráficos, modais) é PT-BR. Strings ficam num módulo central (ver 4.3) — sem biblioteca de i18n, porque o app é mono-locale.
3. **Dados honestos.** Proibido apresentar dado sintético/hardcoded como real. Escalas reais ou explicitamente rotuladas como relativas. Ausência de dados é um estado visível, não um gráfico inventado.
4. **Nada falha em silêncio.** Toda ação tem feedback; toda falha mostra mensagem + caminho (retry); loading tem padrão único.
5. **Ritmo controlado pelo usuário.** Avanço automático é sempre visível, pulável e pausável.
6. **Acessível por padrão.** Modais com focus trap; gráficos com alternativa textual; cor nunca é o único canal; texto de conteúdo ≥ 12 px; interações de teclado não vazam para campos de formulário.
7. **Sem novas dependências** e sem router (decisões de 2026-08-14 e 2026-08-23 em `docs/DECISIONS.md`).

### 4.2 Padrões-alvo (a criar na Fase A)

Novos primitivos em `frontend/src/components/ui/`:

- **`Modal`** — wrapper único: `role="dialog"`/`alertdialog`, `aria-modal`, foco inicial no primeiro campo, **focus trap**, fecha por ESC e overlay-click, restaura `body.style.overflow` ao valor anterior. Substitui a base de `ConfirmDialog`, `UserProfileEditModal`, `LLMSettingsPanel` e futuros modais.
- **`LoadingState`** — spinner padronizado com `role="status"` + texto `sr-only`; variante `Skeleton` para blocos.
- **`EmptyState`** — ícone + título + descrição + ação opcional.
- **`ErrorState`** — `role="alert"`, mensagem amigável, botão "Tentar novamente" quando houver retry.

### 4.3 Strings centralizadas

Criar `frontend/src/content/strings.ts`: módulo de constantes tipadas em PT-BR (ex.: `strings.common.retry`, `strings.study.emptyTitle`). Adoção incremental: cada fatia migra só as strings que toca. Textos travados por E2E (seção 2.4) só mudam junto com o spec.

---

## 5. Plano de implementação

### 5.0 Regras de validação por fatia

| Toquei em… | Validação mínima |
|---|---|
| qualquer arquivo de `frontend/src` | `cd frontend && npm run check` |
| shell de sessão, seleção de perfil, textos de E2E | `npm run check` + specs focais (`tests/e2e`) |
| `docker-compose.yml`, Nginx, proxy Vite, contrato frontend/API | também `./scripts/smoke_local.sh` |

Mapeamento fase → specs focais:

- Fase A: `smoke`
- Fase B: `insights`
- Fase C: `smoke`, `user-profile`, `chat-coach`, `study-session`, `lingvist-session` (textos)
- Fase D: `study-session`, `smoke`
- Fase E: `study-session`, `lingvist-session`
- Fase F: `chat-coach`, `mode-switch`
- Fases G e H: suíte Chromium completa

### Fase A — Fundações e higiene (sem mudança visual)

**A1 — Remover logs e código morto.**
Escopo: `useStudySession.ts`, `useLingvistSession.ts`, `useChatCoachSession.ts`, `InlineGapInput.tsx`, `App.tsx`, `AudioAfterCorrect.tsx` (deletar — código morto), `App.css` (deletar e trocar o import em `App.tsx` por `./index.css`), prop `showAll` de `HintPanel.tsx` (remover; E2E não a usa).
Mudanças: apagar todos os `console.log/console.error` de fluxo normal (manter `console.error` apenas em handlers de erro que ainda não têm estado visível — a Fase D os substitui); deletar arquivos/props mortos.
Aceite: `grep -rn "console.log" frontend/src` vazio; `npm run check` verde; `smoke.spec` verde.

**A2 — Criar primitivos `ui/` (Modal, LoadingState/Skeleton, EmptyState, ErrorState).**
Escopo: novos arquivos em `frontend/src/components/ui/`; sem consumers ainda.
Aceite: `npm run check` verde; componentes documentados com comentários de uso no topo.

**A3 — Criar `src/content/strings.ts`** com as strings compartilhadas (ações comuns, estados, rótulos de modos) e a convenção documentada no cabeçalho do arquivo. Sem consumers ainda.
Aceite: `npm run check` verde.

### Fase B — Honestidade visual (UX-A1…A5)

**B1 — `ThemeClusterMap`:** cores distintas para trilho e preenchimento; PT-BR completo; legenda cobrindo todas as faixas usadas; remover o rodapé que descreve elementos inexistentes; renomear o cabeçalho para o que o componente realmente mostra (lista de temas por desempenho); `role="img"` + resumo textual.
Validação: `npm run check` + `insights.spec`.

**B2 — `WordFrequencyInsight`:** PT-BR; remover a curva `baseCurvePoints` sintética **ou** renderizá-la com rótulo explícito "estimativa de referência" visualmente distinta (tracejada, legenda); remover a prop `userId` se continuar sem uso (verificar callers em `InsightsSection`); manter `data-testid="frequency-chart"`.
Validação: `npm run check` + `insights.spec`.

**B3 — `RecentPerformanceChart`:** corrigir divisão por zero; mostrar escala real (eixo 0–100%) ou rotular explicitamente como "tendência relativa do período"; PT-BR; manter `data-testid="recent-performance"`.
Validação: `npm run check` + `insights.spec`.

**B4 — `ProgressOverTimeChart`:** separar as duas séries em gráficos distintos ou rotular os dois eixos; datas no eixo X (formato `dd/mm`); corrigir divisão por zero; substituir a barra final por denominador real ou removê-la; PT-BR; manter `data-testid="progress-chart"`.
Validação: `npm run check` + `insights.spec`.

**B5 — `ScoreBar`:** `role="progressbar"`, `aria-valuenow`, `aria-valuemin/max`, label visível com unidade ("75/100" ou "bom/regular/fraco" textual ao lado); paleta migrada para os tokens do design system; thresholds documentados em constante nomeada.
Validação: `npm run check` + `chat-coach.spec`.

### Fase C — Idioma PT-BR completo (UX-B1…B5)

**C1 — `LLMSettingsPanel` (pior componente do conjunto):** reescrever sobre o `Modal` da Fase A + classes do design system; PT-BR completo; labels com `htmlFor`; sucesso com `aria-live` e fechamento explícito; estado vazio quando o carregamento falha; curadoria das descrições de modelo (sem tiers/VRAM crus — traduzir para linguagem de benefício).
Validação: `npm run check` + `chat-coach.spec`.

**C2 — Strings residuais:** tagline do `AppBrand` → PT-BR (atualizar `smoke.spec.ts` na mesma fatia); "Tab to accept" → "Tab para aceitar"; `title`/`aria-label` de `CardDisplay` → PT-BR (remover `title` onde duplica `aria-label`); tooltip de atalhos do composer já em PT (manter).
Validação: `npm run check` + specs `smoke` e `study-session`.

**C3 — Camada de apresentação para valores do backend:** criar helper (ex.: `components/contentLabels.ts`) mapeando `domain`, `register`, `quality_status` etc. para PT-BR; aplicar em `ContentContextBadges` e `WordThemeBadge`; nomes de idioma em PT nos formulários (`userSelectionConfig.ts`, verificando os specs que usam `profile-target-en`/`profile-native-lang` — os testids ficam, os textos visíveis mudam).
Validação: `npm run check` + `user-profile.spec` + `study-session.spec`.

**C4 — Normalizar "PT" → "Português" no `HintPanel`** preservando os textos travados `'Pistas'`, `'Tamanho'`, `'Primeira letra'`, `'Resposta'` (exact: true no E2E).
Validação: `npm run check` + `lingvist-session.spec`.

### Fase D — Estados resilientes (UX-C1…C7)

**D1 — StudySession com erro de verdade:** adicionar `errorMessage` + `handleRetryLoad` ao `useStudySession` (espelhando o padrão do Lingvist); tela de erro com `ErrorState` + "Tentar novamente", distinta de "sem cards disponíveis" (`EmptyState`).
Validação: `npm run check` + `study-session.spec`.

**D2 — Erro de submit não finge resposta errada:** em `useStudySession.ts`, falha de rede no submit passa a exibir `ErrorState` separada (sem `correct: false` sintético, sem contar tentativa); verificar que o backend não registra tentativa em falha de transporte (não registra — o request falhou).
Validação: `npm run check` + `study-session.spec`.

**D3 — Indicador global de conexão:** health check do `App.tsx` com estado visível (banner discreto no topo quando a API falha + retry); remover o log de console.
Validação: `npm run check` + `smoke.spec`.

**D4 — Loading/erro consistentes:** adotar `LoadingState`/`Skeleton` em todas as telas; `WordThemeBadge` com skeleton (sem layout shift) e erro visível com retry; `role="alert"`/`aria-live` em erros de formulário e sucesso/erro de settings; retry nos 4 charts.
Validação: `npm run check` + `insights.spec` + `user-profile.spec`.

### Fase E — Ritmo e controle da sessão (UX-D1…D4)

**E1 — Avanço automático visível no Spec4:** barra de progresso/countdown no feedback correto + botão "Próxima agora" + controle para pausar o auto-avanço (persistir em `localStorage`). O default continua 1500 ms; só fica visível e controlável.
Validação: `npm run check` + `study-session.spec`.

**E2 — Lingvist com "Pular áudio":** durante o lock pós-acerto, botão visível que interrompe o áudio e carrega o próximo card imediatamente; pill "reproduzindo áudio" permanece.
Validação: `npm run check` + `lingvist-session.spec`.

**E3 — Indicador de auto-play no Spec4:** pill "reproduzindo" quando o áudio automático tocar (mesmo padrão visual do Lingvist).
Validação: `npm run check` + `study-session.spec`.

**E4 — Reconhecimento de meta diária:** ao atingir `daily_new_limit` (dados já vêm de `stats`/`settings`), mostrar estado de celebração + sugestão do próximo modo a partir de `learning_context.recommended_mode` quando disponível; sessão continua possível depois disso (não bloquear).
Validação: `npm run check` + `study-session.spec`.

### Fase F — Navegação e arquitetura de informação (UX-E1…E5)

**F1 — Histórico do Chat Coach:** nova superfície (drawer/modal sobre o `Modal` da Fase A) listando conversas via `chatApi.listConversations(userId)`; retomar conversa carrega mensagens via `getConversationMessages` e reconecta o WebSocket nessa conversa; excluir com `ConfirmDialog`; botão "Nova conversa" explícito. Antes de implementar, confirmar em `api/app/services/chat_conversation_service.py` o formato real dos payloads (a camada `apiChat.ts` já tipa).
Validação: `npm run check` + `chat-coach.spec` + `mode-switch.spec`.

**F2 — Saída clara:** "Perfis" → "Trocar de perfil" com ícone, nos três modos (`SessionHeader`).
Validação: `npm run check` + specs que clicam em saída (`study-session`, `chat-coach`, `mode-switch`).

**F3 — Insights acessíveis em todos os modos:** adicionar `InsightsSection` também à `LingvistSession` (mesmo contrato de props) e avaliar entrada equivalente no Chat Coach (link/disclosure no `AnalysisPanel` ou no drawer de F1). Documentar a decisão final neste arquivo.
Validação: `npm run check` + `insights.spec` + `lingvist-session.spec`.

**F4 — Retomada de perfil:** destacar na seleção o último perfil usado (`localStorage.lastUserId`) com pill "Última sessão", **sem** auto-login (app multiperfil numa máquina compartilhada).
Validação: `npm run check` + `user-profile.spec`.

**F5 — Troca de modo com rascunho:** ao trocar de modo saindo do Chat Coach com rascunho não vazio, `ConfirmDialog` ("Sair da conversa? O rascunho atual será descartado."). Apenas quando houver rascunho.
Validação: `npm run check` + `mode-switch.spec` + `chat-coach.spec`.

### Fase G — Acessibilidade (UX-F1…F7)

**G1 — Adotar `Modal` em todos os modais** (`ConfirmDialog`, `UserProfileEditModal`, `LLMSettingsPanel` se ainda não foi na C1, drawer do histórico): focus trap, foco inicial, ESC, overlay, restauração correta de `body.style.overflow`, `alertdialog` para ações destrutivas.
**G2 — Teclado da seleção de perfil:** remover o handler global de setas/Enter do `<main>`; navegação por Tab natural (os botões de modo dos cards já são focáveis); se setas forem desejadas, implementar roving tabindex **só** na lista de perfis e nunca ativo dentro de inputs.
**G3 — Gráficos acessíveis:** `role="img"` + `aria-label` + `<details>` com tabela/resumo textual dos dados em cada chart.
**G4 — Cor nunca sozinha:** revisar `ScoreBar` (pós-B5), setas de tendência com texto ("melhorando"), `HintPanel` já tem labels textuais (manter), `ThemeClusterMap` com % em texto (já tem).
**G5 — Tipografia e truncamento:** texto de conteúdo ≥ 12 px (10–11 px só em `eyebrow` decorativo); traduções do `HintPanel` sem `truncate` (usar `line-clamp-2` + quebra natural); remover `title` redundante com `aria-label`.
**G6 — Loading anunciado:** `role="status"` + texto `sr-only` em `ChatCoachLoading` e spinners de botão.
Validação da fase inteira: `npm run check` + suíte Chromium completa.

### Fase H — Polish final (UX-G1…G6)

**H1 — Ghost suggestion:** substituir overlay absoluto por hint abaixo do composer ("Sugestão: …  · Tab para aceitar") ou por overlay com medição real da posição do cursor; manter o atalho Tab e o testid do composer.
**H2 — Feedback do chat no mobile:** trocar o `<details>` escondido por bottom sheet ou aba "Conversa | Feedback" sempre acessível.
**H3 — `SpeakingPractice`:** cronômetro + indicador pulsante + `aria-live` durante gravação; corrigir a instrução órfã do áudio-modelo (ou embutir o botão de ouvir o modelo quando `audio_sentence_url` estiver disponível no modo).
**H4 — `SessionCounter`:** remover o default hardcoded `dailyNewLimit = 15` (exigir `settings`); revisar grid mobile (5 métricas sem divisores quebrados).
**H5 — Semântica de "precisão" do perfil:** `buildProfileStats` exibe `accuracy_today`; ou renomear o rótulo para "precisão hoje", ou trocar a fonte para acurácia agregada — decidir e registrar em `docs/DECISIONS.md`.
Validação da fase inteira: `npm run check` + suíte Chromium completa.

---

## 6. Invariantes a preservar

- **Contratos de API e WebSocket inalterados** (payloads, eventos `draft_feedback`/`assistant_stream_token`/`assistant_done`/`teacher_analysis`). Este plano não toca o backend; se uma fatia exigir mudança de contrato, ela para e vira decisão em `docs/DECISIONS.md` primeiro.
- **Seletores e textos de E2E** da seção 2.4 só mudam junto com o spec, na mesma fatia.
- **Fluxos de teclado atuais:** Enter confere resposta (Spec4/Lingvist), Enter envia mensagem e Shift+Enter quebra linha (chat), Tab aceita sugestão fantasma.
- **Comportamento pedagógico:** SM-2, 6 níveis de pista do Lingvist, debounces de 600/1200 ms do chat, avanço de 1500 ms do Spec4 (fica visível/controlável na Fase E, mas continua o default).
- **Perfis opcionais `audio`/`ai` seguem opcionais:** a UI nunca pode quebrar ou exigir TTS/LLM para funcionar.
- **Tema escuro fixo** e tokens do `tailwind.config.js` como única fonte de cores novas.

## 7. Fora de escopo

- Mudanças de backend, contratos de API/WebSocket ou regras pedagógicas.
- i18n multi-locale (app mono-locale PT-BR), roteador, autenticação.
- Redesign visual/rebranding, tema claro.
- ASR/upload de áudio (bloqueado por decisão pendente de privacidade).
- Novas features pedagógicas além das superfícies citadas (histórico de chat, reconhecimento de meta).

## 8. Checklist de progresso

- [ ] Fase A — Fundações e higiene (A1, A2, A3)
- [ ] Fase B — Honestidade visual (B1…B5)
- [ ] Fase C — Idioma PT-BR (C1…C4)
- [ ] Fase D — Estados resilientes (D1…D4)
- [ ] Fase E — Ritmo e controle (E1…E4)
- [ ] Fase F — Navegação e IA (F1…F5)
- [ ] Fase G — Acessibilidade (G1…G6)
- [ ] Fase H — Polish (H1…H5)

Ao fechar cada fase: marcar aqui, atualizar a Fase 11 em `docs/ROADMAP.md` e, se a direção mudar, registrar em `docs/DECISIONS.md`.

## 9. Riscos e mitigações

| Risco | Mitigação |
|---|---|
| Specs E2E quebram por mudança de texto/seletor | Seção 2.4 como contrato; spec atualizado na mesma fatia; rodar specs focais por fase (5.0) |
| Regressão de timers/sessão ao mexer nos hooks | Fases E/D mexem uma sessão por vez; specs de sessão obrigatórios |
| Escopo escapar para backend | Seção 7; qualquer necessidade de contrato novo vira decisão antes de código |
| Mudança visual sem golden tests passar despercebida | Fatias pequenas + E2E focal + revisão manual guiada pelos critérios de aceite |
| LLM implementadora sem contexto desviar do design system | Seção 4.2 lista os primitivos; Fase A os cria antes de qualquer consumer |
