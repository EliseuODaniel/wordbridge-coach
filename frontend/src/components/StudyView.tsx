import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  HelpCircle,
  Lightbulb,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import { speakText } from '../services/speech';
import type { StudyAnswerResponse, StudyItem } from '../types/contracts';

export type FadingStage = 1 | 2 | 3 | 4;

interface ConstraintCheck {
  label: string;
  passed: boolean;
}

interface StudyViewProps {
  profileId: string;
  initialItem?: StudyItem | null;
  onItemCompleted?: (result: { firstTry: boolean; item: StudyItem }) => void;
  onAskAssistant: (prompt: string, lemma?: string, sentence?: string) => void;
}

const STAGE_META: Record<FadingStage, { label: string; short: string }> = {
  1: { label: '1. Reconhecimento', short: 'Escolha' },
  2: { label: '2. Lacuna Guiada', short: 'Lacuna' },
  3: { label: '3. Escuta Primeiro', short: 'Escuta' },
  4: { label: '4. Produção Guiada', short: 'Produção' },
};

const DISTRACTOR_POOL = [
  'deadline',
  'schedule',
  'agenda',
  'summary',
  'feedback',
  'delivery',
  'request',
  'meeting',
  'update',
  'budget',
  'message',
  'invoice',
];

const normalizeAnswer = (text: string): string =>
  text
    .trim()
    .toLowerCase()
    .replace(/[.,!?;:'"()]/g, '')
    .replace(/\s+/g, ' ');

// Deterministic non-spoiler choice order based on card_id hash
const buildChoices = (item: StudyItem): string[] => {
  const target = item.cloze_target || item.lemma;
  const targetLower = target.toLowerCase();
  const distractors = DISTRACTOR_POOL.filter((w) => w.toLowerCase() !== targetLower).slice(0, 3);
  const all = [target, ...distractors];
  let hash = 0;
  for (let i = 0; i < item.card_id.length; i += 1) {
    hash = (hash * 31 + item.card_id.charCodeAt(i)) >>> 0;
  }
  const rotated: string[] = [];
  for (let i = 0; i < all.length; i += 1) {
    rotated.push(all[(i + (hash % all.length)) % all.length]);
  }
  return rotated;
};

const evaluateConstraints = (
  stage: FadingStage,
  response: string,
  item: StudyItem,
): ConstraintCheck[] => {
  const target = item.cloze_target || item.lemma;
  const normResp = normalizeAnswer(response);
  const normTarget = normalizeAnswer(target);

  if (stage === 4) {
    const words = normResp.split(' ').filter(Boolean);
    return [
      {
        label: `Usa o termo-alvo "${target}"`,
        passed: normResp.includes(normTarget),
      },
      {
        label: 'Frase completa (mínimo 4 palavras)',
        passed: words.length >= 4,
      },
      {
        label: 'Pontuação final clara (. ? !)',
        passed: /[.?!]$/.test(response.trim()),
      },
    ];
  }

  return [
    {
      label: `Começa com "${target.slice(0, 1).toLowerCase()}"`,
      passed: normResp.startsWith(normTarget.slice(0, 1)),
    },
    {
      label: `Comprimento próximo (${target.length} letras)`,
      passed: Math.abs(normResp.length - normTarget.length) <= 2,
    },
    {
      label: 'Correspondência exata com o contexto',
      passed: normResp === normTarget,
    },
  ];
};

const defaultStageForItem = (item: StudyItem): FadingStage => {
  if (item.card_type === 'recognition') return 1;
  if (item.card_type === 'listening') return 3;
  if (item.card_type === 'speaking' || item.card_type === 'recall') return 4;
  return 2;
};

const formatDays = (days: number): string => {
  if (days < 1) return `${Math.max(1, Math.round(days * 24))}h`;
  return `${Math.round(days * 10) / 10}d`;
};

export const StudyView: React.FC<StudyViewProps> = ({
  profileId,
  initialItem,
  onItemCompleted,
  onAskAssistant,
}) => {
  const [item, setItem] = useState<StudyItem | null>(initialItem ?? null);
  const [queueRemaining, setQueueRemaining] = useState<number>(initialItem ? 1 : 0);
  const [loading, setLoading] = useState<boolean>(!initialItem);
  const [stage, setStage] = useState<FadingStage>(initialItem ? defaultStageForItem(initialItem) : 2);

  // Per-card interaction state
  const [responseText, setResponseText] = useState('');
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2>(0);
  const [showTranslation, setShowTranslation] = useState(false);
  const [audioPlayedOnce, setAudioPlayedOnce] = useState(false);
  const [audioRate, setAudioRate] = useState<0.75 | 0.9 | 1.0>(1.0);
  const [attemptCount, setAttemptCount] = useState(0);
  const [status, setStatus] = useState<'idle' | 'wrong_try_1' | 'wrong_try_2' | 'correct'>('idle');
  const [constraints, setConstraints] = useState<ConstraintCheck[]>([]);
  const [answerResult, setAnswerResult] = useState<StudyAnswerResponse | null>(null);
  const [whyOpen, setWhyOpen] = useState(false);
  const [whySlide, setWhySlide] = useState(0);
  const [whyNowExpanded, setWhyNowExpanded] = useState(false);
  const startedAtRef = useRef<number>(Date.now());

  const resetCardState = useCallback((nextItem: StudyItem | null) => {
    setResponseText('');
    setSelectedChoice(null);
    setHintLevel(0);
    setShowTranslation(false);
    setAudioPlayedOnce(false);
    setAttemptCount(0);
    setStatus('idle');
    setConstraints([]);
    setAnswerResult(null);
    setWhyOpen(false);
    setWhySlide(0);
    startedAtRef.current = Date.now();
    if (nextItem) {
      setStage(defaultStageForItem(nextItem));
    }
  }, []);

  const loadNext = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getStudyNext({ profileId, mode: 'all', limit: 1 });
      setQueueRemaining(data.queue_remaining);
      const next = data.items[0] ?? null;
      setItem(next);
      resetCardState(next);
    } catch {
      setItem(null);
    } finally {
      setLoading(false);
    }
  }, [profileId, resetCardState]);

  useEffect(() => {
    if (initialItem) {
      setItem(initialItem);
      resetCardState(initialItem);
      setLoading(false);
      return;
    }
    void loadNext();
  }, [initialItem, loadNext, resetCardState]);

  const choices = useMemo(() => (item ? buildChoices(item) : []), [item]);

  const playSentenceAudio = useCallback(
    async (rateOverride?: 0.75 | 0.9 | 1.0) => {
      if (!item) return;
      const rate = rateOverride ?? audioRate;
      setAudioPlayedOnce(true);
      await speakText(item.full_sentence_en, { rate });
    },
    [item, audioRate],
  );

  const commitToServer = useCallback(
    async (submittedText: string, rating: 1 | 2 | 3 | 4) => {
      if (!item) return;
      const latency = Math.max(200, Date.now() - startedAtRef.current);
      try {
        const res = await api.submitStudyAnswer({
          profile_id: profileId,
          card_id: item.card_id,
          mode: stage === 1 ? 'recognition' : stage === 3 ? 'listening' : stage === 4 ? 'recall' : 'cloze',
          response_text: submittedText,
          rating,
          latency_ms: latency,
        });
        setAnswerResult(res);
      } catch {
        // Keep calm local feedback even if offline
        setAnswerResult({
          card_id: item.card_id,
          review_log_id: 'local',
          accepted: rating >= 2,
          score: rating >= 3 ? 1 : 0.5,
          feedback: 'Registrado localmente.',
          expected_text: item.cloze_target,
          applied_rating: rating,
          next_state: 'review',
          stability: item.stability,
          difficulty: item.difficulty,
          scheduled_days: item.interval_previews.good_days,
          due_at: item.due_at,
        });
      }
      onItemCompleted?.({ firstTry: attemptCount === 0 && rating >= 3, item });
    },
    [item, profileId, stage, attemptCount, onItemCompleted],
  );

  const handleCheck = useCallback(
    async (overrideAnswer?: string) => {
      if (!item || status === 'correct') return;
      const raw = overrideAnswer ?? (stage === 1 ? selectedChoice ?? '' : responseText);
      if (!raw.trim()) return;

      const checks = evaluateConstraints(stage, raw, item);
      setConstraints(checks);
      const isCorrect = checks.every((c) => c.passed);

      if (isCorrect) {
        setStatus('correct');
        const rating: 1 | 2 | 3 | 4 = attemptCount === 0 && hintLevel === 0 ? 3 : 2;
        await commitToServer(raw, rating);
        return;
      }

      const nextAttempts = attemptCount + 1;
      setAttemptCount(nextAttempts);
      if (nextAttempts === 1) {
        setStatus('wrong_try_1');
      } else {
        setStatus('wrong_try_2');
      }
    },
    [item, status, stage, selectedChoice, responseText, attemptCount, hintLevel, commitToServer],
  );

  // Keyboard shortcuts: 1-4 for Stage 1, H for hint, Space for Stage 3 audio
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!item || whyOpen) return;
      const target = event.target as HTMLElement | null;
      const isTyping = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (!isTyping && stage === 1 && status !== 'correct' && ['1', '2', '3', '4'].includes(event.key)) {
        const idx = Number(event.key) - 1;
        if (choices[idx]) {
          event.preventDefault();
          setSelectedChoice(choices[idx]);
        }
      }
      if (!isTyping && event.key.toLowerCase() === 'h' && status !== 'correct') {
        event.preventDefault();
        setHintLevel((prev) => (prev < 2 ? ((prev + 1) as 1 | 2) : prev));
      }
      if (!isTyping && event.code === 'Space' && stage === 3) {
        event.preventDefault();
        void playSentenceAudio();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, whyOpen, stage, status, choices, playSentenceAudio]);

  if (loading) {
    return (
      <div
        className="mx-auto max-w-[640px] rounded-3xl border p-8 text-center text-sm"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--ink-muted)',
        }}
      >
        Carregando próximo exercício FSRS-6...
      </div>
    );
  }

  if (!item) {
    return (
      <div
        className="mx-auto max-w-[640px] rounded-3xl border p-8 text-center"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <h2 className="font-reading text-xl font-medium" style={{ color: 'var(--ink-primary)' }}>
          Sessão concluída por hoje
        </h2>
        <p className="mt-2 text-sm" style={{ color: 'var(--ink-muted)' }}>
          Nenhum card pendente na fila. Que tal ler um texto i+1 e minerar novas frases?
        </p>
        <button
          type="button"
          onClick={() => void loadNext()}
          className="btn-tactile mt-5 rounded-2xl px-5 py-2.5 text-sm font-semibold text-white"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          Verificar fila novamente
        </button>
      </div>
    );
  }

  const targetWord = item.cloze_target || item.lemma;
  const promptParts = item.prompt_en.split('_____');
  const listeningLocked = stage === 3 && !audioPlayedOnce;

  const whySlides = [
    {
      title: '1. Contexto & Núcleo',
      body: `Na frase "${item.full_sentence_en}", o termo "${targetWord}" carrega o sentido de "${item.pt_br_gloss}".`,
      highlight: item.definition_en,
    },
    {
      title: '2. Contraste PT ↔ EN',
      body: `Em português dizemos "${item.translation_pt}". Em inglês, "${targetWord}" entra direto no bloco natural sem preposição extra.`,
      highlight: `Forma esperada: ${targetWord}${item.ipa ? ` · ${item.ipa}` : ''}`,
    },
    {
      title: '3. Retenção FSRS-6',
      body: `Estabilidade atual: ${item.stability.toFixed(1)}d · Dificuldade: ${item.difficulty.toFixed(1)}. Revisar em contexto aumenta a recuperabilidade de longo prazo.`,
      highlight: `Próxima revisão (Bom): ${formatDays(item.interval_previews.good_days)}`,
    },
  ];

  return (
    <div className="mx-auto max-w-[640px] space-y-4">
      {/* Stage Switcher + Queue Meta */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex flex-wrap items-center gap-1 rounded-2xl border p-1"
          role="tablist"
          aria-label="Estágio de Concreteness Fading"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {([1, 2, 3, 4] as FadingStage[]).map((s) => {
            const active = stage === s;
            return (
              <button
                key={s}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setStage(s);
                  setStatus('idle');
                  setConstraints([]);
                  setResponseText('');
                  setSelectedChoice(null);
                }}
                className="rounded-xl px-2.5 py-1 text-xs font-medium transition-colors"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--ink-muted)',
                }}
              >
                {STAGE_META[s].short}
              </button>
            );
          })}
        </div>

        <span className="text-xs font-medium tabular-nums" style={{ color: 'var(--ink-muted)' }}>
          Restantes: {queueRemaining}
        </span>
      </div>

      {/* Calm 2-Zone Focus Canvas */}
      <article
        key={item.card_id}
        className={`overflow-hidden rounded-3xl border ${status === 'wrong_try_1' || status === 'wrong_try_2' ? 'animate-shake-x' : ''}`}
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor:
            status === 'correct'
              ? 'var(--success-border)'
              : status === 'wrong_try_1' || status === 'wrong_try_2'
                ? 'var(--amber-border)'
                : 'var(--border-subtle)',
        }}
      >
        {/* ZONE 1: Editorial Stimulus */}
        <div className="p-5 sm:p-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <span
                className="rounded-full px-2.5 py-0.5 font-semibold"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                {STAGE_META[stage].label}
              </span>
              <span
                className="rounded-full px-2 py-0.5 font-medium"
                style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--ink-muted)' }}
              >
                {item.cefr_level} · {item.domain.replace(/_/g, ' ')}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              {stage === 3 && (
                <div className="flex items-center gap-1">
                  {([0.75, 0.9, 1.0] as const).map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setAudioRate(rate)}
                      className="rounded-lg border px-1.5 py-0.5 text-[11px] font-medium tabular-nums"
                      style={{
                        backgroundColor: audioRate === rate ? 'var(--accent-soft)' : 'transparent',
                        borderColor: audioRate === rate ? 'var(--accent)' : 'var(--border-subtle)',
                        color: audioRate === rate ? 'var(--accent)' : 'var(--ink-muted)',
                      }}
                    >
                      {rate}x
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={() => void playSentenceAudio()}
                aria-label="Ouvir frase em inglês"
                className="flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--ink-primary)',
                }}
              >
                <Volume2 className="h-3.5 w-3.5" />
                Ouvir
              </button>
            </div>
          </div>

          {/* Stimulus Display by Stage */}
          {stage === 3 && status !== 'correct' && status !== 'wrong_try_2' ? (
            <div
              className="rounded-2xl border border-dashed p-5 text-center"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
              }}
            >
              <p className="text-sm font-medium" style={{ color: 'var(--ink-primary)' }}>
                Escuta primeiro: aperte <strong>Ouvir</strong> (ou <kbd className="font-mono">Espaço</kbd>) antes de responder.
              </p>
              <p className="mt-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
                O texto em inglês será revelado somente após sua resposta.
              </p>
              <button
                type="button"
                onClick={() => void playSentenceAudio()}
                className="btn-tactile mt-4 inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <Volume2 className="h-4 w-4" />
                {audioPlayedOnce ? 'Repetir áudio' : 'Reproduzir frase'}
              </button>
            </div>
          ) : stage === 2 && promptParts.length === 2 ? (
            <p className="font-reading text-xl leading-relaxed sm:text-2xl" style={{ color: 'var(--ink-primary)' }}>
              {promptParts[0]}
              <input
                type="text"
                aria-label="Completar lacuna"
                disabled={status === 'correct'}
                value={responseText}
                onChange={(e) => setResponseText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleCheck();
                  }
                }}
                placeholder="..."
                className="mx-1.5 inline-block w-36 border-b-2 bg-transparent px-1.5 py-0.5 text-center font-sans text-lg font-semibold outline-none"
                style={{
                  borderColor: 'var(--accent)',
                  color: 'var(--ink-primary)',
                }}
              />
              {promptParts[1]}
            </p>
          ) : stage === 4 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
                Crie sua própria frase usando:
              </p>
              <div className="flex items-baseline gap-2.5">
                <span className="font-reading text-2xl font-semibold" style={{ color: 'var(--ink-primary)' }}>
                  {targetWord}
                </span>
                {item.ipa && (
                  <span className="text-sm" style={{ color: 'var(--ink-muted)' }}>
                    {item.ipa}
                  </span>
                )}
              </div>
              <p className="text-sm" style={{ color: 'var(--ink-secondary)' }}>
                Sentido em PT-BR: <strong>{item.pt_br_gloss}</strong>
              </p>
            </div>
          ) : (
            <p className="font-reading text-xl leading-relaxed sm:text-2xl" style={{ color: 'var(--ink-primary)' }}>
              {status === 'correct' || status === 'wrong_try_2'
                ? item.full_sentence_en
                : item.prompt_en}
            </p>
          )}

          {/* Collapsible Translation Cue & Progressive Hints */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowTranslation((prev) => !prev)}
              className="rounded-lg border px-2.5 py-1 text-xs font-medium"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--ink-secondary)',
              }}
            >
              {showTranslation ? 'Ocultar tradução' : 'Ver tradução PT-BR'}
            </button>
            {status !== 'correct' && (
              <button
                type="button"
                onClick={() => setHintLevel((prev) => (prev < 2 ? ((prev + 1) as 1 | 2) : prev))}
                className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--ink-secondary)',
                }}
              >
                <Lightbulb className="h-3.5 w-3.5" />
                Dica ({hintLevel}/2)
              </button>
            )}
          </div>

          {showTranslation && (
            <p className="mt-2.5 text-sm italic" style={{ color: 'var(--ink-muted)' }}>
              “{item.translation_pt}”
            </p>
          )}

          {hintLevel > 0 && status !== 'correct' && (
            <div
              className="mt-2.5 rounded-xl border px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--info-bg)',
                borderColor: 'var(--info-border)',
                color: 'var(--info-ink)',
              }}
            >
              {hintLevel === 1
                ? `Dica 1: Começa com "${targetWord.slice(0, 1).toUpperCase()}" e tem ${targetWord.length} letras.`
                : `Dica 2: Significa "${item.pt_br_gloss}" (${targetWord.slice(0, 2)}...).`}
            </div>
          )}
        </div>

        {/* ZONE 2: Response Tray */}
        <div
          className="border-t p-5 sm:px-7"
          style={{
            backgroundColor: 'var(--bg-tray)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {stage === 1 && (
            <div className="grid grid-cols-2 gap-2.5">
              {choices.map((choice, idx) => {
                const selected = selectedChoice === choice;
                return (
                  <button
                    key={choice}
                    type="button"
                    disabled={status === 'correct'}
                    onClick={() => setSelectedChoice(choice)}
                    className="choice-tactile flex items-center gap-2.5 rounded-2xl border px-3.5 py-3 text-left text-sm font-medium"
                    style={{
                      backgroundColor: selected ? 'var(--accent-soft)' : 'var(--bg-card)',
                      borderColor: selected ? 'var(--accent)' : 'var(--border-subtle)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    <kbd
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border font-mono text-xs tabular-nums"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--ink-muted)',
                      }}
                    >
                      {idx + 1}
                    </kbd>
                    <span>{choice}</span>
                  </button>
                );
              })}
            </div>
          )}

          {stage === 3 && (
            <div className="space-y-2">
              <input
                type="text"
                aria-label="Palavra ouvida na frase"
                disabled={listeningLocked || status === 'correct'}
                value={responseText}
                onChange={(e) => setResponseText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleCheck();
                  }
                }}
                placeholder={
                  listeningLocked
                    ? 'Ouça o áudio acima para liberar o campo...'
                    : 'Digite a palavra-chave ouvida...'
                }
                className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--ink-primary)',
                }}
              />
            </div>
          )}

          {stage === 4 && (
            <div className="space-y-2.5">
              <textarea
                rows={2}
                aria-label="Sua frase em inglês"
                disabled={status === 'correct'}
                value={responseText}
                onChange={(e) => setResponseText(e.target.value)}
                placeholder={`Escreva uma frase em inglês usando "${targetWord}"...`}
                className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--ink-primary)',
                }}
              />
              <button
                type="button"
                onClick={() =>
                  onAskAssistant(
                    `Faça uma revisão socrática da minha frase com "${targetWord}": "${responseText || '(ainda não escrevi)'}". Não dê a resposta pronta de primeira.`,
                    targetWord,
                    responseText,
                  )
                }
                className="inline-flex items-center gap-1.5 text-xs font-semibold"
                style={{ color: 'var(--accent)' }}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Pedir revisão socrática ao Assistente
              </button>
            </div>
          )}

          {/* Non-Punitive Amber Error Banner (Try 1 & Try 2) */}
          {(status === 'wrong_try_1' || status === 'wrong_try_2') && (
            <div
              role="status"
              data-testid="study-amber-feedback"
              className="mt-4 rounded-2xl border p-3.5"
              style={{
                backgroundColor: 'var(--amber-bg)',
                borderColor: 'var(--amber-border)',
                color: 'var(--amber-ink)',
              }}
            >
              <div className="text-xs font-bold uppercase tracking-wide">
                {status === 'wrong_try_1'
                  ? 'Quase lá — tente mais uma vez'
                  : '2ª tentativa — revelação gentil disponível'}
              </div>
              <ul className="mt-2 space-y-1 text-xs">
                {constraints.map((c) => (
                  <li key={c.label} className="flex items-center gap-1.5">
                    <span className="font-bold">{c.passed ? '✓' : '×'}</span>
                    <span>{c.label}</span>
                  </li>
                ))}
              </ul>

              {status === 'wrong_try_2' && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5" style={{ borderColor: 'var(--amber-border)' }}>
                  <span className="text-xs">
                    Forma esperada: <strong>{targetWord}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      setStatus('correct');
                      await commitToServer(targetWord, 1);
                    }}
                    className="rounded-xl border px-3 py-1.5 text-xs font-semibold"
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--amber-border)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    Registrar revisão e continuar
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Correct Banner */}
          {status === 'correct' && (
            <div
              role="status"
              data-testid="study-success-feedback"
              className="mt-4 rounded-2xl border p-3.5"
              style={{
                backgroundColor: 'var(--success-bg)',
                borderColor: 'var(--success-border)',
                color: 'var(--success-ink)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide">
                    {attemptCount === 0 ? 'Excelente — 1ª tentativa' : 'Consolidado com apoio'}
                  </div>
                  <p className="mt-0.5 text-xs">
                    {item.full_sentence_en}
                    {answerResult
                      ? ` · próxima revisão em ${formatDays(answerResult.scheduled_days)}`
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setWhySlide(0);
                    setWhyOpen(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--success-border)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  Por quê?
                </button>
              </div>
            </div>
          )}

          {/* Primary Action Bar */}
          <div className="mt-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setWhySlide(0);
                setWhyOpen(true);
              }}
              className="inline-flex items-center gap-1 text-xs font-medium"
              style={{ color: 'var(--ink-muted)' }}
            >
              <HelpCircle className="h-3.5 w-3.5" />
              Por quê?
            </button>

            {status === 'correct' ? (
              <button
                type="button"
                onClick={() => void loadNext()}
                className="btn-tactile inline-flex items-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-semibold text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                Próximo card
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={
                  listeningLocked ||
                  (stage === 1 ? !selectedChoice : !responseText.trim())
                }
                onClick={() => void handleCheck()}
                className="btn-tactile rounded-2xl px-5 py-2.5 text-sm font-semibold text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                Verificar
              </button>
            )}
          </div>
        </div>
      </article>

      {/* Collapsible "Por que este exercício agora?" FSRS telemetry panel */}
      <div
        className="rounded-2xl border"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <button
          type="button"
          onClick={() => setWhyNowExpanded((prev) => !prev)}
          aria-expanded={whyNowExpanded}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-medium"
          style={{ color: 'var(--ink-secondary)' }}
        >
          <span>Por que este exercício agora? (FSRS-6)</span>
          {whyNowExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {whyNowExpanded && (
          <div
            className="grid grid-cols-2 gap-3 border-t px-4 py-3 text-xs tabular-nums sm:grid-cols-4"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--ink-muted)' }}
          >
            <div>
              <div>Estado</div>
              <div className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
                {item.state}
              </div>
            </div>
            <div>
              <div>Estabilidade</div>
              <div className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
                {item.stability.toFixed(1)}d
              </div>
            </div>
            <div>
              <div>Dificuldade</div>
              <div className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
                {item.difficulty.toFixed(1)}
              </div>
            </div>
            <div>
              <div>Próx. Bom / Fácil</div>
              <div className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
                {formatDays(item.interval_previews.good_days)} /{' '}
                {formatDays(item.interval_previews.easy_days)}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* "Por quê?" 3-Slide Visual Storyboard Modal */}
      {whyOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Storyboard visual — Por quê?"
          onClick={() => setWhyOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl border p-5 shadow-xl"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span
                className="rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                Por quê? · Slide {whySlide + 1} de {whySlides.length}
              </span>
              <button
                type="button"
                onClick={() => setWhyOpen(false)}
                aria-label="Fechar storyboard"
                className="rounded-lg p-1.5"
                style={{ color: 'var(--ink-muted)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div
              className="rounded-2xl border p-4"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <h3 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
                {whySlides[whySlide].title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                {whySlides[whySlide].body}
              </p>
              <div
                className="mt-3 rounded-xl border px-3 py-2 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--ink-primary)',
                }}
              >
                {whySlides[whySlide].highlight}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between">
              <button
                type="button"
                disabled={whySlide === 0}
                onClick={() => setWhySlide((s) => Math.max(0, s - 1))}
                className="inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium disabled:opacity-40"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--ink-primary)',
                }}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Anterior
              </button>

              <div className="flex gap-1.5">
                {whySlides.map((_, idx) => (
                  <span
                    key={idx}
                    className="h-2 w-2 rounded-full"
                    style={{
                      backgroundColor: idx === whySlide ? 'var(--accent)' : 'var(--border-strong)',
                    }}
                  />
                ))}
              </div>

              {whySlide < whySlides.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setWhySlide((s) => Math.min(whySlides.length - 1, s + 1))}
                  className="btn-tactile inline-flex items-center gap-1 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  Próximo
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setWhyOpen(false)}
                  className="btn-tactile rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  Entendi
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
