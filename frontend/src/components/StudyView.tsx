import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  HelpCircle,
  Lightbulb,
  Plus,
  RotateCcw,
  Sparkles,
  Timer,
  Undo2,
  Volume2,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import { speakText } from '../services/speech';
import type {
  ConstraintCheck,
  ContrastiveDrill,
  L1InterferenceHit,
  StudyAnswerResponse,
  StudyItem,
} from '../types/contracts';

export type FadingStage = 1 | 2 | 3 | 4;
export type StudySubMode = 'adaptive' | 'chunks' | 'contrastive' | 'fluency';

interface StudyViewProps {
  profileId: string;
  initialItem?: StudyItem | null;
  initialMode?: StudySubMode;
  onItemCompleted?: (result: { firstTry: boolean; item: StudyItem }) => void;
  onAskAssistant: (prompt: string, lemma?: string, sentence?: string) => void;
}

const STAGE_META: Record<FadingStage, { label: string; short: string }> = {
  1: { label: '1. Reconhecimento', short: 'Escolha' },
  2: { label: '2. Lacuna Guiada', short: 'Lacuna' },
  3: { label: '3. Escuta Primeiro', short: 'Escuta' },
  4: { label: '4. Produção Guiada', short: 'Produção' },
};

const MODE_TABS: Array<{ id: StudySubMode; label: string }> = [
  { id: 'adaptive', label: 'Adaptativo (FSRS-6)' },
  { id: 'chunks', label: 'Montar Frase (Chunks)' },
  { id: 'contrastive', label: 'Clínica PT→EN' },
  { id: 'fluency', label: 'Fluência 60s' },
];

// Deterministic non-spoiler choice order using REAL backend POS/CEFR distractors
const buildChoicesFromBackend = (item: StudyItem): string[] => {
  const target = (item.cloze_target || item.lemma).trim();
  const targetLower = target.toLowerCase();
  const seen = new Set<string>([targetLower]);
  const distractorTexts: string[] = [];

  for (const d of item.distractors ?? []) {
    const text = (d.display_text || d.lemma).trim();
    const key = text.toLowerCase();
    if (text && !seen.has(key)) {
      seen.add(key);
      distractorTexts.push(text);
    }
    if (distractorTexts.length >= 3) break;
  }

  const all = [target, ...distractorTexts];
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

// Deterministic tile list from backend `chunk_tiles` (or tokenized sentence fallback)
const buildChunkTiles = (item: StudyItem): string[] => {
  if (item.chunk_tiles && item.chunk_tiles.length > 0) {
    return item.chunk_tiles;
  }
  const words = item.full_sentence_en
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length <= 1) return words;
  let hash = 0;
  for (let i = 0; i < item.card_id.length; i += 1) {
    hash = (hash * 31 + item.card_id.charCodeAt(i)) >>> 0;
  }
  const copy = [...words];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    hash = (hash * 1664525 + 1013904223) >>> 0;
    const j = hash % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
};

const defaultStageForItem = (item: StudyItem): FadingStage => {
  if (item.fading_stage && item.fading_stage >= 1 && item.fading_stage <= 4) {
    return item.fading_stage as FadingStage;
  }
  if (item.card_type === 'recognition') return 1;
  if (item.card_type === 'listening') return 3;
  if (item.card_type === 'speaking' || item.card_type === 'recall') return 4;
  return 2;
};

const formatDays = (days: number): string => {
  if (days < 1) return `${Math.max(1, Math.round(days * 24))}h`;
  return `${Math.round(days * 10) / 10}d`;
};

const L1TrapCallout: React.FC<{ trap: L1InterferenceHit }> = ({ trap }) => (
  <div
    data-testid="l1-trap-callout"
    role="note"
    className="mt-3 rounded-2xl border p-3.5 text-xs"
    style={{
      backgroundColor: 'var(--amber-bg)',
      borderColor: 'var(--amber-border)',
      color: 'var(--amber-ink)',
    }}
  >
    <div className="flex items-center gap-1.5 font-bold uppercase tracking-wide">
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
      Armadilha PT-BR → EN · {trap.category.replace(/_/g, ' ')}
    </div>
    <p className="mt-1.5 font-medium">{trap.pt_br_pattern}</p>
    <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
      <div
        className="rounded-xl border px-2.5 py-1.5"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--amber-border)' }}
      >
        <span className="block text-[10px] font-semibold uppercase opacity-75">Evite (calque)</span>
        <span className="line-through">{trap.wrong_example}</span>
      </div>
      <div
        className="rounded-xl border px-2.5 py-1.5"
        style={{
          backgroundColor: 'var(--success-bg)',
          borderColor: 'var(--success-border)',
          color: 'var(--success-ink)',
        }}
      >
        <span className="block text-[10px] font-semibold uppercase opacity-75">Inglês natural</span>
        <span className="font-semibold">{trap.natural_en}</span>
      </div>
    </div>
    <p className="mt-2 leading-relaxed">{trap.explanation_pt}</p>
    {trap.tip_pt && (
      <p className="mt-1 font-medium">Dica: {trap.tip_pt}</p>
    )}
  </div>
);

export const StudyView: React.FC<StudyViewProps> = ({
  profileId,
  initialItem,
  initialMode = 'adaptive',
  onItemCompleted,
  onAskAssistant,
}) => {
  const [subMode, setSubMode] = useState<StudySubMode>(initialMode);

  // Sync external initialMode updates (e.g. jump from Four Strands CTA)
  useEffect(() => {
    setSubMode(initialMode);
  }, [initialMode]);

  // Adaptive / Chunk Assembly state
  const [item, setItem] = useState<StudyItem | null>(initialItem ?? null);
  const [queueRemaining, setQueueRemaining] = useState<number>(initialItem ? 1 : 0);
  const [loading, setLoading] = useState<boolean>(!initialItem && (initialMode === 'adaptive' || initialMode === 'chunks'));
  const [stage, setStage] = useState<FadingStage>(initialItem ? defaultStageForItem(initialItem) : 2);
  const [submitting, setSubmitting] = useState(false);

  // Per-card interaction state
  const [responseText, setResponseText] = useState('');
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [selectedTileIndices, setSelectedTileIndices] = useState<number[]>([]);
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2>(0);
  const [showTranslation, setShowTranslation] = useState(false);
  const [audioPlayedOnce, setAudioPlayedOnce] = useState(false);
  const [audioRate, setAudioRate] = useState<0.75 | 0.9 | 1.0>(1.0);
  const [attemptCount, setAttemptCount] = useState(0);
  const [status, setStatus] = useState<'idle' | 'wrong_try_1' | 'wrong_try_2' | 'correct'>('idle');
  const [constraints, setConstraints] = useState<ConstraintCheck[]>([]);
  const [answerResult, setAnswerResult] = useState<StudyAnswerResponse | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [whyOpen, setWhyOpen] = useState(false);
  const [whySlide, setWhySlide] = useState(0);
  const [whyNowExpanded, setWhyNowExpanded] = useState(false);
  const startedAtRef = useRef<number>(Date.now());

  // Contrastive Clinic (PT -> EN) state
  const [drills, setDrills] = useState<ContrastiveDrill[]>([]);
  const [drillsLoading, setDrillsLoading] = useState(false);
  const [drillIdx, setDrillIdx] = useState(0);
  const [drillChoice, setDrillChoice] = useState<string | null>(null);
  const [harvestedDrills, setHarvestedDrills] = useState<Record<string, boolean>>({});
  const [harvestingId, setHarvestingId] = useState<string | null>(null);

  // Fluency 60s Sprint state
  const [sprintItems, setSprintItems] = useState<StudyItem[]>([]);
  const [sprintLoading, setSprintLoading] = useState(false);
  const [sprintRunning, setSprintRunning] = useState(false);
  const [sprintFinished, setSprintFinished] = useState(false);
  const [sprintSecondsLeft, setSprintSecondsLeft] = useState(60);
  const [sprintIdx, setSprintIdx] = useState(0);
  const [sprintCompleted, setSprintCompleted] = useState(0);
  const [sprintCorrect, setSprintCorrect] = useState(0);
  const [sprintTotalMs, setSprintTotalMs] = useState(0);
  const sprintItemStartRef = useRef<number>(Date.now());

  const resetCardState = useCallback((nextItem: StudyItem | null) => {
    setResponseText('');
    setSelectedChoice(null);
    setSelectedTileIndices([]);
    setHintLevel(0);
    setShowTranslation(false);
    setAudioPlayedOnce(false);
    setAttemptCount(0);
    setStatus('idle');
    setConstraints([]);
    setAnswerResult(null);
    setErrorBanner(null);
    setWhyOpen(false);
    setWhySlide(0);
    startedAtRef.current = Date.now();
    if (nextItem) {
      setStage(defaultStageForItem(nextItem));
    }
  }, []);

  const loadNext = useCallback(
    async (modeOverride?: 'all' | 'chunk_assembly') => {
      setLoading(true);
      setErrorBanner(null);
      const apiMode = modeOverride ?? (subMode === 'chunks' ? 'chunk_assembly' : 'all');
      try {
        const data = await api.getStudyNext({ profileId, mode: apiMode, limit: 1 });
        setQueueRemaining(data.queue_remaining);
        const next = data.items[0] ?? null;
        setItem(next);
        resetCardState(next);
      } catch {
        setItem(null);
      } finally {
        setLoading(false);
      }
    },
    [profileId, subMode, resetCardState],
  );

  // Load appropriate dataset when subMode changes
  useEffect(() => {
    if (subMode === 'adaptive' || subMode === 'chunks') {
      if (initialItem && subMode === initialMode) {
        setItem(initialItem);
        resetCardState(initialItem);
        setLoading(false);
        return;
      }
      void loadNext(subMode === 'chunks' ? 'chunk_assembly' : 'all');
      return;
    }

    if (subMode === 'contrastive') {
      const controller = new AbortController();
      setDrillsLoading(true);
      setDrillIdx(0);
      setDrillChoice(null);
      api
        .getContrastiveDrills(profileId, 12, controller.signal)
        .then((res) => setDrills(res.drills ?? []))
        .catch(() => setDrills([]))
        .finally(() => setDrillsLoading(false));
      return () => controller.abort();
    }

    if (subMode === 'fluency') {
      const controller = new AbortController();
      setSprintLoading(true);
      setSprintRunning(false);
      setSprintFinished(false);
      setSprintSecondsLeft(60);
      setSprintIdx(0);
      setSprintCompleted(0);
      setSprintCorrect(0);
      setSprintTotalMs(0);
      api
        .getFluencySprint(profileId, 20, controller.signal)
        .then((res) => setSprintItems(res.items ?? []))
        .catch(() => setSprintItems([]))
        .finally(() => setSprintLoading(false));
      return () => controller.abort();
    }
  }, [subMode, profileId, initialItem, initialMode, loadNext, resetCardState]);

  // 60s Fluency Sprint countdown
  useEffect(() => {
    if (!sprintRunning) return;
    if (sprintSecondsLeft <= 0) {
      setSprintRunning(false);
      setSprintFinished(true);
      return;
    }
    const timer = window.setInterval(() => {
      setSprintSecondsLeft((prev) => {
        if (prev <= 1) {
          setSprintRunning(false);
          setSprintFinished(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sprintRunning, sprintSecondsLeft]);

  const choices = useMemo(() => (item ? buildChoicesFromBackend(item) : []), [item]);
  const chunkTiles = useMemo(() => (item ? buildChunkTiles(item) : []), [item]);
  const assembledSentence = useMemo(
    () => selectedTileIndices.map((idx) => chunkTiles[idx]).filter(Boolean).join(' '),
    [selectedTileIndices, chunkTiles],
  );

  const playSentenceAudio = useCallback(
    async (rateOverride?: 0.75 | 0.9 | 1.0) => {
      if (!item) return;
      const rate = rateOverride ?? audioRate;
      setAudioPlayedOnce(true);
      await speakText(item.full_sentence_en, { rate });
    },
    [item, audioRate],
  );

  const handleCheck = useCallback(
    async (overrideAnswer?: string, explicitRating?: 1 | 2 | 3 | 4) => {
      if (!item || submitting || (status === 'correct' && !explicitRating)) return;
      const isChunkMode = subMode === 'chunks';
      const raw =
        overrideAnswer ??
        (isChunkMode
          ? assembledSentence
          : stage === 1
            ? selectedChoice ?? ''
            : responseText);
      if (!raw.trim()) return;

      const nextAttempts = attemptCount + 1;
      const latency = Math.max(200, Date.now() - startedAtRef.current);
      const apiMode = isChunkMode
        ? 'chunk_assembly'
        : stage === 1
          ? 'recognition'
          : stage === 3
            ? 'listening'
            : stage === 4
              ? 'recall'
              : 'cloze';

      setSubmitting(true);
      setErrorBanner(null);

      try {
        const res = await api.submitStudyAnswer({
          profile_id: profileId,
          card_id: item.card_id,
          mode: apiMode,
          response_text: raw,
          rating: explicitRating,
          latency_ms: latency,
          hints_used: hintLevel,
          attempts: nextAttempts,
        });

        setAnswerResult(res);
        setConstraints(res.constraints ?? []);

        if (res.accepted || explicitRating !== undefined) {
          setStatus('correct');
          onItemCompleted?.({
            firstTry: attemptCount === 0 && hintLevel === 0 && res.accepted,
            item,
          });
        } else {
          setAttemptCount(nextAttempts);
          setStatus(nextAttempts === 1 ? 'wrong_try_1' : 'wrong_try_2');
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error
            ? err.message
            : 'Não foi possível avaliar no servidor agora. Verifique a conexão local.',
        );
      } finally {
        setSubmitting(false);
      }
    },
    [
      item,
      submitting,
      status,
      subMode,
      assembledSentence,
      stage,
      selectedChoice,
      responseText,
      attemptCount,
      profileId,
      hintLevel,
      onItemCompleted,
    ],
  );

  // Keyboard shortcuts: 1-4 for Stage 1, 1-9 & Backspace for Chunk Assembly, H for hint, Space for Stage 3 audio
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!item || whyOpen) return;
      const target = event.target as HTMLElement | null;
      const isTyping = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (subMode === 'chunks' && !isTyping && status !== 'correct') {
        if (/^[1-9]$/.test(event.key)) {
          const idx = Number(event.key) - 1;
          if (idx < chunkTiles.length && !selectedTileIndices.includes(idx)) {
            event.preventDefault();
            setSelectedTileIndices((prev) => [...prev, idx]);
          }
          return;
        }
        if (event.key === 'Backspace' && selectedTileIndices.length > 0) {
          event.preventDefault();
          setSelectedTileIndices((prev) => prev.slice(0, -1));
          return;
        }
      }

      if (subMode === 'adaptive' && !isTyping && stage === 1 && status !== 'correct' && ['1', '2', '3', '4'].includes(event.key)) {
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
      if (subMode === 'adaptive' && !isTyping && event.code === 'Space' && stage === 3) {
        event.preventDefault();
        void playSentenceAudio();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, whyOpen, subMode, stage, status, choices, chunkTiles, selectedTileIndices, playSentenceAudio]);

  const handleHarvestDrill = async (drill: ContrastiveDrill) => {
    setHarvestingId(drill.id);
    try {
      await api.harvestErrorCard({
        profile_id: profileId,
        wrong_text: drill.wrong_sentence,
        natural_text: drill.correct_sentence,
        target_lemma: drill.answer,
        pt_br_gloss: drill.pt_br_trap,
        explanation_pt: drill.explanation_pt,
        l1_category: drill.category,
      });
      setHarvestedDrills((prev) => ({ ...prev, [drill.id]: true }));
    } finally {
      setHarvestingId(null);
    }
  };

  const handleFluencyChoice = (choice: string) => {
    const current = sprintItems[sprintIdx];
    if (!current || !sprintRunning) return;
    const elapsed = Math.max(150, Date.now() - sprintItemStartRef.current);
    const expected = (current.cloze_target || current.lemma).trim().toLowerCase();
    const ok = choice.trim().toLowerCase() === expected;

    setSprintCompleted((n) => n + 1);
    if (ok) setSprintCorrect((n) => n + 1);
    setSprintTotalMs((ms) => ms + elapsed);

    // Fire-and-forget FSRS/strand log
    void api
      .submitStudyAnswer({
        profile_id: profileId,
        card_id: current.card_id,
        mode: 'fluency',
        response_text: choice,
        rating: ok ? 3 : 2,
        latency_ms: elapsed,
      })
      .catch(() => undefined);

    const nextIdx = sprintIdx + 1;
    if (nextIdx >= sprintItems.length) {
      setSprintRunning(false);
      setSprintFinished(true);
    } else {
      setSprintIdx(nextIdx);
      sprintItemStartRef.current = Date.now();
    }
  };

  const renderModeSwitcher = () => (
    <div
      className="flex flex-wrap items-center gap-1 rounded-2xl border p-1"
      role="tablist"
      aria-label="Modo de estudo"
      style={{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {MODE_TABS.map((tab) => {
        const active = subMode === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => setSubMode(tab.id)}
            className="rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors"
            style={{
              backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
              color: active ? 'var(--accent)' : 'var(--ink-muted)',
            }}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );

  // Mode 3: Contrastive Clinic (PT-BR -> EN)
  if (subMode === 'contrastive') {
    const drill = drills[drillIdx] ?? null;
    const answered = drill !== null && drillChoice !== null;
    const isCorrect = answered && drillChoice === drill.answer;

    return (
      <div className="mx-auto max-w-[680px] space-y-4">
        {renderModeSwitcher()}

        {drillsLoading ? (
          <div
            className="rounded-3xl border p-8 text-center text-sm"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)', color: 'var(--ink-muted)' }}
          >
            Carregando Clínica PT-BR → EN...
          </div>
        ) : !drill ? (
          <div
            className="rounded-3xl border p-8 text-center text-sm"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)', color: 'var(--ink-muted)' }}
          >
            Nenhum exercício contrastivo disponível no momento.
          </div>
        ) : (
          <article
            className="overflow-hidden rounded-3xl border"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="space-y-4 p-5 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span
                  className="rounded-full px-2.5 py-0.5 font-semibold"
                  style={{ backgroundColor: 'var(--amber-bg)', color: 'var(--amber-ink)' }}
                >
                  Clínica PT→EN · {drill.category.replace(/_/g, ' ')}
                </span>
                <span className="tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                  Drill {drillIdx + 1} de {drills.length}
                </span>
              </div>

              <div>
                <h2 className="text-base font-semibold" style={{ color: 'var(--ink-primary)' }}>
                  {drill.title_pt}
                </h2>
                <p className="mt-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
                  Armadilha comum: {drill.pt_br_trap}
                </p>
              </div>

              <div
                className="rounded-2xl border p-4"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <p className="font-reading text-lg leading-relaxed" style={{ color: 'var(--ink-primary)' }}>
                  {drill.prompt_en}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {drill.options.map((opt) => {
                  const chosen = drillChoice === opt;
                  const right = answered && opt === drill.answer;
                  const wrong = answered && chosen && opt !== drill.answer;
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={answered}
                      onClick={() => setDrillChoice(opt)}
                      className="choice-tactile rounded-2xl border px-3.5 py-3 text-left text-sm font-medium"
                      style={{
                        backgroundColor: right
                          ? 'var(--success-bg)'
                          : wrong
                            ? 'var(--amber-bg)'
                            : 'var(--bg-card)',
                        borderColor: right
                          ? 'var(--success-border)'
                          : wrong
                            ? 'var(--amber-border)'
                            : 'var(--border-subtle)',
                        color: right
                          ? 'var(--success-ink)'
                          : wrong
                            ? 'var(--amber-ink)'
                            : 'var(--ink-primary)',
                      }}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>

              {answered && (
                <div
                  className="space-y-3 rounded-2xl border p-4 text-xs"
                  style={{
                    backgroundColor: isCorrect ? 'var(--success-bg)' : 'var(--amber-bg)',
                    borderColor: isCorrect ? 'var(--success-border)' : 'var(--amber-border)',
                    color: isCorrect ? 'var(--success-ink)' : 'var(--amber-ink)',
                  }}
                >
                  <div className="font-bold uppercase tracking-wide">
                    {isCorrect ? 'Acertou o contraste!' : `Forma natural: ${drill.answer}`}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div
                      className="rounded-xl border px-3 py-2"
                      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)', color: 'var(--ink-secondary)' }}
                    >
                      <span className="block text-[10px] font-semibold uppercase opacity-75">Interferência PT-BR</span>
                      <span className="line-through">{drill.wrong_sentence}</span>
                    </div>
                    <div
                      className="rounded-xl border px-3 py-2"
                      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--success-border)', color: 'var(--ink-primary)' }}
                    >
                      <span className="block text-[10px] font-semibold uppercase opacity-75">Inglês natural</span>
                      <span className="font-semibold">{drill.correct_sentence}</span>
                    </div>
                  </div>
                  <p className="leading-relaxed">{drill.explanation_pt}</p>
                  {drill.tip_pt && <p className="font-medium">Dica: {drill.tip_pt}</p>}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      disabled={Boolean(harvestedDrills[drill.id]) || harvestingId === drill.id}
                      onClick={() => void handleHarvestDrill(drill)}
                      className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold"
                      style={{
                        backgroundColor: 'var(--bg-card)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--ink-primary)',
                      }}
                    >
                      {harvestedDrills[drill.id] ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Adicionado ao FSRS
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" />
                          {harvestingId === drill.id ? 'Salvando...' : 'Adicionar ao FSRS'}
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setDrillChoice(null);
                        setDrillIdx((i) => (i + 1) % drills.length);
                      }}
                      className="btn-tactile inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      Próximo contraste
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </article>
        )}
      </div>
    );
  }

  // Mode 4: Fluency 60s Sprint
  if (subMode === 'fluency') {
    const currentSprintItem = sprintItems[sprintIdx] ?? null;
    const sprintChoices = currentSprintItem ? buildChoicesFromBackend(currentSprintItem) : [];
    const avgMs = sprintCompleted > 0 ? Math.round(sprintTotalMs / sprintCompleted) : 0;

    return (
      <div className="mx-auto max-w-[680px] space-y-4">
        {renderModeSwitcher()}

        <article
          className="rounded-3xl border p-5 sm:p-7"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Timer className="h-4 w-4" style={{ color: 'var(--accent)' }} />
              <h2 className="text-base font-semibold" style={{ color: 'var(--ink-primary)' }}>
                Sprint de Fluência 60s
              </h2>
            </div>
            <div className="flex items-center gap-3 text-xs font-semibold tabular-nums">
              <span
                className="rounded-full px-2.5 py-1"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                {sprintSecondsLeft}s
              </span>
              <span style={{ color: 'var(--ink-muted)' }}>
                {sprintCompleted} itens · {avgMs > 0 ? `${avgMs} ms/item` : '—'}
              </span>
            </div>
          </div>

          {sprintLoading ? (
            <p className="mt-6 text-center text-sm" style={{ color: 'var(--ink-muted)' }}>
              Selecionando itens conhecidos de alta estabilidade...
            </p>
          ) : sprintItems.length === 0 ? (
            <p className="mt-6 text-center text-sm" style={{ color: 'var(--ink-muted)' }}>
              Revise alguns cards primeiro para liberar itens conhecidos no Sprint de Fluência.
            </p>
          ) : sprintFinished ? (
            <div className="mt-6 space-y-4 text-center">
              <div
                className="rounded-2xl border p-5"
                style={{
                  backgroundColor: 'var(--success-bg)',
                  borderColor: 'var(--success-border)',
                  color: 'var(--success-ink)',
                }}
              >
                <div className="text-xs font-bold uppercase tracking-wide">Sprint concluído</div>
                <div className="mt-2 text-2xl font-semibold tabular-nums">
                  {sprintCompleted} itens · {avgMs} ms/item
                </div>
                <p className="mt-1 text-xs">
                  Precisão rápida: {sprintCompleted > 0 ? Math.round((sprintCorrect / sprintCompleted) * 100) : 0}% ({sprintCorrect}/{sprintCompleted})
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSprintSecondsLeft(60);
                  setSprintIdx(0);
                  setSprintCompleted(0);
                  setSprintCorrect(0);
                  setSprintTotalMs(0);
                  setSprintFinished(false);
                  setSprintRunning(true);
                  sprintItemStartRef.current = Date.now();
                }}
                className="btn-tactile inline-flex items-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-semibold text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <RotateCcw className="h-4 w-4" />
                Novo Sprint 60s
              </button>
            </div>
          ) : !sprintRunning ? (
            <div className="mt-6 space-y-4 text-center">
              <p className="text-sm leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                Treino de <strong>automaticidade</strong> (Pilar Fluência de Paul Nation): apenas vocabulário já conhecido, foco em velocidade sem hesitação.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSprintRunning(true);
                  sprintItemStartRef.current = Date.now();
                }}
                className="btn-tactile inline-flex items-center gap-2 rounded-2xl px-5 py-3 text-sm font-semibold text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <Timer className="h-4 w-4" />
                Começar 60 segundos ({sprintItems.length} itens prontos)
              </button>
            </div>
          ) : currentSprintItem ? (
            <div className="mt-5 space-y-4">
              <div
                className="rounded-2xl border p-4"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <p className="font-reading text-xl leading-relaxed" style={{ color: 'var(--ink-primary)' }}>
                  {currentSprintItem.prompt_en}
                </p>
                <p className="mt-1.5 text-xs italic" style={{ color: 'var(--ink-muted)' }}>
                  {currentSprintItem.pt_br_gloss}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {sprintChoices.map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    onClick={() => handleFluencyChoice(choice)}
                    className="choice-tactile rounded-2xl border px-3.5 py-3 text-left text-sm font-semibold"
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    {choice}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </article>
      </div>
    );
  }

  // Modes 1 & 2: Adaptive (FSRS-6) and Chunk Assembly
  if (loading) {
    return (
      <div className="mx-auto max-w-[680px] space-y-4">
        {renderModeSwitcher()}
        <div
          className="rounded-3xl border p-8 text-center text-sm"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--ink-muted)',
          }}
        >
          Carregando próximo exercício FSRS-6...
        </div>
      </div>
    );
  }

  if (!item) {
    return (
      <div className="mx-auto max-w-[680px] space-y-4">
        {renderModeSwitcher()}
        <div
          className="rounded-3xl border p-8 text-center"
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
      </div>
    );
  }

  const targetWord = item.cloze_target || item.lemma;
  const promptParts = item.prompt_en.split('_____');
  const isChunkMode = subMode === 'chunks';
  const listeningLocked = !isChunkMode && stage === 3 && !audioPlayedOnce;

  // Prefer backend storyboard steps when available
  const whySlides =
    answerResult?.storyboard && answerResult.storyboard.length > 0
      ? answerResult.storyboard.map((s) => ({
          title: `${s.step}. ${s.title}`,
          body: s.explanation_pt,
          highlight: s.visual_cue,
        }))
      : [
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

  const canCheck = isChunkMode
    ? selectedTileIndices.length > 0
    : !listeningLocked && (stage === 1 ? Boolean(selectedChoice) : Boolean(responseText.trim()));

  return (
    <div className="mx-auto max-w-[680px] space-y-4">
      {renderModeSwitcher()}

      {/* Stage Switcher (Adaptive only) + Queue Meta */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!isChunkMode ? (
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
                    setAnswerResult(null);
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
        ) : (
          <span className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
            Monte a frase natural clicando nos blocos (ou teclas 1–9)
          </span>
        )}

        <span className="text-xs font-medium tabular-nums" style={{ color: 'var(--ink-muted)' }}>
          Restantes: {queueRemaining}
        </span>
      </div>

      {/* Calm 2-Zone Focus Canvas */}
      <article
        key={`${subMode}-${item.card_id}`}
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
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className="rounded-full px-2.5 py-0.5 font-semibold"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                {isChunkMode ? 'Montar Frase (Chunks)' : STAGE_META[stage].label}
              </span>
              <span
                className="rounded-full px-2 py-0.5 font-medium"
                style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--ink-muted)' }}
              >
                {item.cefr_level} · {item.domain.replace(/_/g, ' ')}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              {!isChunkMode && stage === 3 && (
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

          {/* Stimulus Display */}
          {isChunkMode ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
                Tradução-guia em PT-BR
              </p>
              <p className="font-reading text-xl leading-relaxed" style={{ color: 'var(--ink-primary)' }}>
                “{item.translation_pt}”
              </p>
              <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                Termo em foco: <strong>{item.pt_br_gloss}</strong>
              </p>
            </div>
          ) : stage === 3 && status !== 'correct' && status !== 'wrong_try_2' ? (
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
          {!isChunkMode && (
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
          )}

          {!isChunkMode && showTranslation && (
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
              {answerResult?.hint?.text
                ? answerResult.hint.text
                : hintLevel === 1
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
          {/* Chunk Tile Assembly Widget */}
          {isChunkMode && (
            <div className="space-y-3" data-testid="chunk-assembly-widget">
              <div
                className="min-h-14 rounded-2xl border p-3"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-strong)',
                }}
              >
                {selectedTileIndices.length === 0 ? (
                  <p className="text-xs italic" style={{ color: 'var(--ink-muted)' }}>
                    Sua frase montada aparecerá aqui...
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedTileIndices.map((tileIdx, pos) => (
                      <button
                        key={`sel-${tileIdx}-${pos}`}
                        type="button"
                        disabled={status === 'correct'}
                        onClick={() =>
                          setSelectedTileIndices((prev) => prev.filter((_, i) => i !== pos))
                        }
                        className="rounded-xl border px-2.5 py-1 text-sm font-medium"
                        style={{
                          backgroundColor: 'var(--accent-soft)',
                          borderColor: 'var(--accent)',
                          color: 'var(--ink-primary)',
                        }}
                      >
                        {chunkTiles[tileIdx]}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {chunkTiles.map((tile, idx) => {
                  const used = selectedTileIndices.includes(idx);
                  return (
                    <button
                      key={`tile-${idx}-${tile}`}
                      type="button"
                      disabled={used || status === 'correct'}
                      onClick={() => setSelectedTileIndices((prev) => [...prev, idx])}
                      className="choice-tactile inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-medium disabled:opacity-35"
                      style={{
                        backgroundColor: 'var(--bg-card)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--ink-primary)',
                      }}
                    >
                      {idx < 9 && (
                        <kbd
                          className="font-mono text-[10px] tabular-nums"
                          style={{ color: 'var(--ink-muted)' }}
                        >
                          {idx + 1}
                        </kbd>
                      )}
                      <span>{tile}</span>
                    </button>
                  );
                })}
              </div>

              {selectedTileIndices.length > 0 && status !== 'correct' && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedTileIndices((prev) => prev.slice(0, -1))}
                    className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--ink-secondary)' }}
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    Desfazer
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedTileIndices([])}
                    className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--ink-secondary)' }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Limpar
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Stage 1: Real POS/CEFR Distractor Choices */}
          {!isChunkMode && stage === 1 && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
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

          {!isChunkMode && stage === 3 && (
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

          {!isChunkMode && stage === 4 && (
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

          {errorBanner && (
            <div
              role="alert"
              className="mt-3 rounded-xl border px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--amber-bg)',
                borderColor: 'var(--amber-border)',
                color: 'var(--amber-ink)',
              }}
            >
              {errorBanner}
            </div>
          )}

          {/* Non-Punitive Amber Error Banner (Real Backend Constraints + Progressive Hint) */}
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

              {answerResult?.feedback && (
                <p className="mt-1 text-xs">{answerResult.feedback}</p>
              )}

              {constraints.length > 0 && (
                <ul className="mt-2 space-y-1 text-xs">
                  {constraints.map((c) => (
                    <li key={c.label} className="flex items-start gap-1.5">
                      <span className="font-bold">{c.passed ? '✓' : '×'}</span>
                      <span>
                        {c.label}
                        {c.detail ? ` — ${c.detail}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {answerResult?.hint && !answerResult.hint.reveals_answer && (
                <p className="mt-2 text-xs font-medium">
                  Dica guiada: {answerResult.hint.text}
                </p>
              )}

              {status === 'wrong_try_2' && (
                <div
                  className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5"
                  style={{ borderColor: 'var(--amber-border)' }}
                >
                  <span className="text-xs">
                    Forma esperada:{' '}
                    <strong>{answerResult?.expected_text || (isChunkMode ? item.full_sentence_en : targetWord)}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCheck(
                        answerResult?.expected_text || (isChunkMode ? item.full_sentence_en : targetWord),
                        1,
                      )
                    }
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

          {/* Warm Amber PT-BR -> EN L1 Interference Callout Card */}
          {answerResult?.l1_trap && <L1TrapCallout trap={answerResult.l1_trap} />}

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
                disabled={submitting || !canCheck}
                onClick={() => void handleCheck()}
                className="btn-tactile rounded-2xl px-5 py-2.5 text-sm font-semibold text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                {submitting ? 'Verificando...' : 'Verificar'}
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
            className="space-y-2.5 border-t px-4 py-3 text-xs"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--ink-muted)' }}
          >
            {item.why_now && (
              <p className="leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                {item.why_now}
              </p>
            )}
            <div className="grid grid-cols-2 gap-3 tabular-nums sm:grid-cols-4">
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
          </div>
        )}
      </div>

      {/* "Por quê?" Visual Storyboard Modal */}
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
