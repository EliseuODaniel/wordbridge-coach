import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Send,
  Sparkles,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../services/api';
import type {
  AssistantCapabilities,
  AssistantContextSnapshot,
  AssistantMessage,
  AssistantProposal,
  WbVisualBlock,
} from '../types/contracts';
import { SimpleMarkdown, WbVisualCard } from './WbVisualCard';
import { extractVisualSegments } from '../utils/wbVisual';

export type AssistantMode = 'coach' | 'agent';
export type AssistantProviderChoice = 'gemini-agy' | 'codex-chatgpt' | 'api' | 'offline-demo';

interface AssistantDockProps {
  open: boolean;
  onClose: () => void;
  expanded?: boolean;
  onToggleExpand?: () => void;
  profileId: string;
  context: AssistantContextSnapshot;
  initialDraft?: string;
  onDraftConsumed?: () => void;
  onProposalApplied?: () => void;
}

const PROVIDERS: Array<{
  id: AssistantProviderChoice;
  label: string;
  apiProvider: 'agy' | 'codex' | 'api' | 'mock';
}> = [
  { id: 'gemini-agy', label: 'Gemini · agy', apiProvider: 'agy' },
  { id: 'codex-chatgpt', label: 'Codex · ChatGPT', apiProvider: 'codex' },
  { id: 'api', label: 'API', apiProvider: 'api' },
  { id: 'offline-demo', label: 'Offline Demo', apiProvider: 'mock' },
];

const buildQuickPrompts = (context: AssistantContextSnapshot): string[] => {
  switch (context.view) {
    case 'study':
      return [
        context.lemma
          ? `Explique "${context.lemma}" em 2 exemplos cotidianos sem dar spoiler direto.`
          : 'Me ajude com uma dica socrática para o card atual.',
        'Compare falsos cognatos ligados a este tema.',
        'Monte um bloco visual de revisão de 5 minutos.',
      ];
    case 'reader':
      return [
        'Gere um texto curto i+1 (A2/B1) sobre rotina de trabalho.',
        context.readingTitle
          ? `Resuma as 3 expressões mais úteis de "${context.readingTitle}".`
          : 'Quais frases vale minerar para o FSRS?',
      ];
    case 'speak':
      return [
        'Me dê uma dica TextPA de ritmo e pausas para esta frase.',
        'Proponha uma micro-missão de 4 turnos sobre standup.',
      ];
    case 'progress':
      return [
        'Analise minha retenção e sugira um plano para palavras frágeis.',
        'Crie uma sessão personalizada de 10 minutos.',
      ];
    default:
      return [
        'Monte meu plano de 10 minutos para hoje.',
        'Quais são minhas palavras mais frágeis agora?',
        'Gere um texto i+1 curto para ler hoje.',
      ];
  }
};

const buildOfflineDemoReply = (
  prompt: string,
  mode: AssistantMode,
  context: AssistantContextSnapshot,
): { message: AssistantMessage; proposals: AssistantProposal[] } => {
  const now = new Date().toISOString();
  const demoVisual: WbVisualBlock =
    mode === 'agent'
      ? {
          version: 1,
          kind: 'steps',
          title: 'Plano Assistido de 10 Minutos',
          subtitle: `Contexto: ${context.label}`,
          steps: [
            { step: 1, label: 'Aquecimento FSRS', detail: 'Revisar 5 itens com maior lapso', status: 'active' },
            { step: 2, label: 'Leitura i+1', detail: 'Ler 1 parágrafo e minerar 1 frase útil', status: 'pending' },
            { step: 3, label: 'Fala em voz alta', detail: 'Gravar 1 turno de 20s sem pausas longas', status: 'pending' },
          ],
        }
      : {
          version: 1,
          kind: 'comparison',
          title: context.lemma ? `Contraste prático: ${context.lemma}` : 'Contraste rápido PT ↔ EN',
          columns: ['Inglês', 'Uso natural', 'Atenção'],
          rows: [
            ['schedule', 'Let’s check the schedule.', 'Substantivo ou verbo (agendar)'],
            ['agenda', 'What is on the agenda?', 'Pauta de reunião, não calendário'],
          ],
        };

  const proposals: AssistantProposal[] =
    mode === 'agent'
      ? [
          {
            id: `demo-prop-${Date.now()}`,
            proposal_type: 'custom_session',
            title: 'Sessão focada de 10 minutos',
            summary: `Agrupa itens pendentes relacionados a "${prompt.slice(0, 48)}" sem alterar seu perfil automaticamente.`,
            payload: { focus: prompt, card_count: 8 },
            status: 'pending',
            created_at: now,
          },
        ]
      : [];

  return {
    message: {
      id: `demo-msg-${Date.now()}`,
      role: 'assistant',
      content:
        mode === 'agent'
          ? `**[Modo Agente · Offline Demo]** Preparei um plano estruturado para **${context.label}** e gerei uma proposta abaixo para sua aprovação explícita.`
          : `**[Modo Conversa · Offline Demo]** Entendi seu pedido sobre **${context.label}**. Observe o contraste abaixo e tente montar uma frase curta usando o padrão natural.`,
      visual_blocks: [demoVisual],
      tool_calls:
        mode === 'agent'
          ? [{ name: 'get_learner_snapshot', arguments: {}, ok: true }]
          : [],
      model: 'offline-demo',
      created_at: now,
    },
    proposals,
  };
};

export const AssistantDock: React.FC<AssistantDockProps> = ({
  open,
  onClose,
  expanded = false,
  onToggleExpand,
  profileId,
  context,
  initialDraft,
  onDraftConsumed,
  onProposalApplied,
}) => {
  const [mode, setMode] = useState<AssistantMode>('coach');
  const [provider, setProvider] = useState<AssistantProviderChoice>('gemini-agy');
  const [capabilities, setCapabilities] = useState<AssistantCapabilities | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [proposals, setProposals] = useState<AssistantProposal[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const feedEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    api
      .getAssistantCapabilities(controller.signal)
      .then((caps) => setCapabilities(caps))
      .catch(() => {
        setCapabilities({
          available: false,
          provider: 'offline-demo',
          base_url: '',
          model: 'offline-demo',
          mcp_tools_enabled: false,
          deterministic_fallback: true,
        });
      });
    return () => controller.abort();
  }, [open]);

  useEffect(() => {
    if (open && initialDraft) {
      setDraft(initialDraft);
      onDraftConsumed?.();
    }
  }, [open, initialDraft, onDraftConsumed]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 60);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [messages, proposals]);

  const quickPrompts = useMemo(() => buildQuickPrompts(context), [context]);

  if (!open) return null;

  const ensureThread = async (): Promise<string> => {
    if (threadId) return threadId;
    const created = await api.createAssistantThread({
      profile_id: profileId,
      title: `Sessão · ${context.label}`,
      context: {
        view: context.view,
        lemma: context.lemma,
        readingTitle: context.readingTitle,
        missionTitle: context.missionTitle,
      },
    });
    setThreadId(created.id);
    return created.id;
  };

  const handleSend = async (customText?: string) => {
    const content = (customText ?? draft).trim();
    if (!content || sending) return;

    setDraft('');
    setStatusError(null);
    const optimisticUser: AssistantMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);

    if (provider === 'offline-demo') {
      const demo = buildOfflineDemoReply(content, mode, context);
      setMessages((prev) => [...prev, demo.message]);
      if (demo.proposals.length) {
        setProposals((prev) => [...prev, ...demo.proposals]);
      }
      return;
    }

    setSending(true);
    try {
      const activeThreadId = await ensureThread();
      const apiProvider =
        PROVIDERS.find((p) => p.id === provider)?.apiProvider ?? 'agy';
      const response = await api.sendAssistantTurn(activeThreadId, {
        content,
        mode: mode === 'agent' ? 'agent' : 'coach',
        provider: apiProvider,
      });
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticUser.id),
        response.user_message,
        response.assistant_message,
      ]);
      if (response.proposals?.length) {
        setProposals((prev) => [...prev, ...response.proposals]);
      }
    } catch {
      const demo = buildOfflineDemoReply(content, mode, context);
      setStatusError('Gateway local indisponível — exibindo resposta determinística Offline Demo.');
      setMessages((prev) => [...prev, demo.message]);
      if (demo.proposals.length) {
        setProposals((prev) => [...prev, ...demo.proposals]);
      }
    } finally {
      setSending(false);
    }
  };

  const handleProposalAction = async (proposal: AssistantProposal, action: 'approve' | 'reject') => {
    if (proposal.id.startsWith('demo-prop-')) {
      setProposals((prev) =>
        prev.map((p) =>
          p.id === proposal.id
            ? { ...p, status: action === 'approve' ? 'approved' : 'rejected' }
            : p,
        ),
      );
      if (action === 'approve') onProposalApplied?.();
      return;
    }

    try {
      if (action === 'approve') {
        await api.approveProposal(proposal.id);
      } else {
        await api.rejectProposal(proposal.id);
      }
      setProposals((prev) =>
        prev.map((p) =>
          p.id === proposal.id
            ? { ...p, status: action === 'approve' ? 'approved' : 'rejected' }
            : p,
        ),
      );
      if (action === 'approve') onProposalApplied?.();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Falha ao atualizar proposta.');
    }
  };

  const innerWidthClass = expanded ? 'mx-auto w-full max-w-4xl' : 'w-full';

  return (
    <aside
      role="complementary"
      aria-label="Assistente WordBridge"
      data-testid="assistant-dock"
      data-expanded={expanded ? 'true' : 'false'}
      className={`sticky top-0 flex h-dvh min-w-0 flex-1 flex-col border-l pb-14 lg:pb-0 ${
        expanded ? '' : 'lg:w-[390px] lg:flex-none lg:shrink-0 xl:w-[430px]'
      }`}
      style={{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Header */}
      <div
        className="flex h-14 shrink-0 items-center justify-between border-b px-4"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
              Assistente Adro
            </h2>
            <p className="truncate text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              Contexto: {context.label}
              {context.lemma ? ` · "${context.lemma}"` : ''}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {onToggleExpand && (
            <button
              type="button"
              onClick={onToggleExpand}
              aria-label={expanded ? 'Restaurar painel lateral' : 'Expandir Assistente'}
              title={expanded ? 'Restaurar painel lateral' : 'Expandir para tela inteira'}
              className="hidden rounded-lg p-1.5 transition-colors lg:inline-flex"
              style={{ color: 'var(--ink-muted)' }}
            >
              {expanded ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar Assistente"
            title="Fechar Assistente (Esc)"
            className="rounded-lg p-1.5 transition-colors"
            style={{ color: 'var(--ink-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Controls Bar: Mode Toggle + Provider Picker */}
      <div
        className="shrink-0 border-b px-4 py-2.5"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className={`${innerWidthClass} flex flex-wrap items-center justify-between gap-2`}>
          <div
            className="inline-flex rounded-xl border p-0.5 text-xs font-medium"
            role="tablist"
            aria-label="Modo do assistente"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'coach'}
              onClick={() => setMode('coach')}
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 transition-colors"
              style={{
                backgroundColor: mode === 'coach' ? 'var(--accent-soft)' : 'transparent',
                color: mode === 'coach' ? 'var(--accent)' : 'var(--ink-muted)',
              }}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Conversa
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'agent'}
              onClick={() => setMode('agent')}
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 transition-colors"
              style={{
                backgroundColor: mode === 'agent' ? 'var(--accent-soft)' : 'transparent',
                color: mode === 'agent' ? 'var(--accent)' : 'var(--ink-muted)',
              }}
            >
              <Wrench className="h-3.5 w-3.5" />
              Agente (MCP)
            </button>
          </div>

          <label className="flex items-center gap-1.5 text-xs">
            <span className="sr-only">Provedor do assistente</span>
            <select
              aria-label="Provedor do assistente"
              value={provider}
              onChange={(e) => setProvider(e.target.value as AssistantProviderChoice)}
              className="rounded-lg border px-2 py-1 text-xs font-medium"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--ink-primary)',
              }}
            >
              {PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Message Feed */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className={`${innerWidthClass} space-y-3`}>
          {messages.length === 0 && (
            <div
              className="rounded-2xl border p-4 text-sm"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--ink-primary)' }}>
                <Bot className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                Como posso ajudar agora?
              </div>
              <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                {mode === 'agent'
                  ? 'No modo Agente (MCP), consulto sua fila FSRS e proponho missões, leituras ou sessões para você aprovar antes de salvar.'
                  : 'No modo Conversa, explico padrões de inglês sem spoilers, comparo termos e gero blocos visuais sob demanda.'}
              </p>
              {capabilities && (
                <p className="mt-2 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  Servidor: {capabilities.available ? `${capabilities.provider} (${capabilities.model})` : 'Fallback determinístico local ativo'}
                </p>
              )}
            </div>
          )}

          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            const parsed = extractVisualSegments(msg.content);
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className="max-w-[92%] space-y-2.5 rounded-2xl border px-3.5 py-2.5"
                  style={{
                    backgroundColor: isUser ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                    borderColor: isUser ? 'var(--accent)' : 'var(--border-subtle)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  {parsed.segments.map((seg, idx) =>
                    seg.type === 'visual' ? (
                      <WbVisualCard key={idx} block={seg.block} />
                    ) : (
                      <SimpleMarkdown key={idx} text={seg.text} />
                    ),
                  )}
                  {msg.visual_blocks?.map((block, idx) => (
                    <WbVisualCard key={`vb-${idx}`} block={block} />
                  ))}
                  {msg.tool_calls && msg.tool_calls.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {msg.tool_calls.map((tc, idx) => (
                        <span
                          key={`${tc.name}-${idx}`}
                          className="rounded-md border px-1.5 py-0.5 font-mono text-[10px]"
                          style={{
                            backgroundColor: 'var(--bg-card)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--ink-muted)',
                          }}
                        >
                          MCP: {tc.name} {tc.ok ? '✓' : '×'}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Proposals */}
          {proposals.map((prop) => (
            <div
              key={prop.id}
              className="rounded-2xl border p-3.5"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--accent)',
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span
                    className="text-[10px] font-semibold uppercase tracking-wide"
                    style={{ color: 'var(--accent)' }}
                  >
                    Proposta · {prop.proposal_type}
                  </span>
                  <h4 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
                    {prop.title}
                  </h4>
                  <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
                    {prop.summary}
                  </p>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-2">
                {prop.status === 'pending' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleProposalAction(prop, 'approve')}
                      className="btn-tactile flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-white"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      <Check className="h-3.5 w-3.5" />
                      Aprovar e aplicar
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleProposalAction(prop, 'reject')}
                      className="flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--ink-secondary)',
                      }}
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Recusar
                    </button>
                  </>
                ) : (
                  <span
                    className="rounded-full px-2.5 py-0.5 text-xs font-medium"
                    style={{
                      backgroundColor:
                        prop.status === 'approved' ? 'var(--success-bg)' : 'var(--bg-elevated)',
                      color:
                        prop.status === 'approved' ? 'var(--success-ink)' : 'var(--ink-muted)',
                    }}
                  >
                    {prop.status === 'approved' ? 'Aprovada e aplicada' : 'Recusada'}
                  </span>
                )}
              </div>
            </div>
          ))}

          {statusError && (
            <div
              className="rounded-xl border px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--amber-bg)',
                borderColor: 'var(--amber-border)',
                color: 'var(--amber-ink)',
              }}
            >
              {statusError}
            </div>
          )}

          {sending && (
            <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--ink-muted)' }}>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Consultando assistente...
            </div>
          )}
          <div ref={feedEndRef} />
        </div>
      </div>

      {/* Quick Prompt Chips + Composer */}
      <div
        className="shrink-0 border-t p-3"
        style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-card)' }}
      >
        <div className={innerWidthClass}>
          <div className="mb-2.5 flex gap-1.5 overflow-x-auto pb-1">
            {quickPrompts.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => void handleSend(chip)}
                className="shrink-0 rounded-full border px-2.5 py-1 text-xs transition-colors"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--ink-secondary)',
                }}
              >
                {chip}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="flex items-center gap-2"
          >
            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                mode === 'agent'
                  ? 'Peça uma missão, texto i+1 ou sessão personalizada...'
                  : 'Pergunte sobre uma palavra, frase ou pronúncia...'
              }
              className="min-w-0 flex-1 rounded-xl border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--ink-primary)',
              }}
            />
            <button
              type="submit"
              disabled={!draft.trim() || sending}
              aria-label="Enviar mensagem ao assistente"
              className="btn-tactile flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
};
