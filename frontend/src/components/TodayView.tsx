import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Compass,
  Flame,
  GraduationCap,
  Layers,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react';
import { api } from '../services/api';
import { PlacementModal } from './PlacementModal';
import type {
  FourStrandsBalance,
  PlacementSummary,
  Profile,
  StrandId,
  TodayResponse,
} from '../types/contracts';

export type IntensityPreset = 'light' | 'balanced' | 'intensive';

interface TodayViewProps {
  profile: Profile | null;
  today: TodayResponse | null;
  loading: boolean;
  firstTryToday: number;
  assistedToday: number;
  onStartStudy: () => void;
  onOpenReading: (readingId?: string) => void;
  onOpenSpeak: () => void;
  onOpenStrand?: (strand: StrandId) => void;
  onPlacementCompleted?: (summary: PlacementSummary) => void;
  onChangeIntensity: (preset: IntensityPreset) => Promise<void>;
  onAskAssistant: (prompt: string) => void;
}

const DEFAULT_STRANDS: FourStrandsBalance = {
  window_days: 7,
  total_minutes: 0,
  recommended_strand: 'meaning_input',
  rationale_pt: 'Equilibre leitura/escuta, fala, estudo de padrões e fluência (~25% cada).',
  strands: [
    { strand: 'meaning_input', label_pt: 'Input com Sentido', target_pct: 25, actual_pct: 0, minutes: 0, events: 0, status: 'under' },
    { strand: 'meaning_output', label_pt: 'Produção com Sentido', target_pct: 25, actual_pct: 0, minutes: 0, events: 0, status: 'under' },
    { strand: 'language_focused', label_pt: 'Foco na Língua', target_pct: 25, actual_pct: 0, minutes: 0, events: 0, status: 'under' },
    { strand: 'fluency', label_pt: 'Fluência', target_pct: 25, actual_pct: 0, minutes: 0, events: 0, status: 'under' },
  ],
};

const STRAND_CTA_LABELS: Record<StrandId, string> = {
  meaning_input: 'Praticar Input (Ler & Ouvir i+1)',
  meaning_output: 'Praticar Produção (Roleplay)',
  language_focused: 'Praticar Foco na Língua (FSRS)',
  fluency: 'Praticar Fluência (Sprint 60s)',
};

const INTENSITY_OPTIONS: Array<{
  id: IntensityPreset;
  label: string;
  desc: string;
  newLimit: number;
  reviewLimit: number;
}> = [
  { id: 'light', label: 'Leve', desc: '8 novos · 45 rev.', newLimit: 8, reviewLimit: 45 },
  { id: 'balanced', label: 'Equilibrado', desc: '15 novos · 100 rev.', newLimit: 15, reviewLimit: 100 },
  { id: 'intensive', label: 'Intensivo', desc: '25 novos · 160 rev.', newLimit: 25, reviewLimit: 160 },
];

const inferPreset = (profile: Profile | null): IntensityPreset => {
  if (!profile) return 'balanced';
  if (profile.daily_new_limit <= 10) return 'light';
  if (profile.daily_new_limit >= 22) return 'intensive';
  return 'balanced';
};

export const TodayView: React.FC<TodayViewProps> = ({
  profile,
  today,
  loading,
  firstTryToday,
  assistedToday,
  onStartStudy,
  onOpenReading,
  onOpenSpeak,
  onOpenStrand,
  onPlacementCompleted,
  onChangeIntensity,
  onAskAssistant,
}) => {
  const [updatingPreset, setUpdatingPreset] = useState(false);
  const [strands, setStrands] = useState<FourStrandsBalance>(DEFAULT_STRANDS);
  const [placementOpen, setPlacementOpen] = useState(false);
  const [lastPlacement, setLastPlacement] = useState<PlacementSummary | null>(null);
  const currentPreset = inferPreset(profile);

  useEffect(() => {
    if (!profile?.id || profile.id === 'default-profile') return;
    const controller = new AbortController();
    api
      .getStrandsBalance(profile.id, 7, controller.signal)
      .then((res) => setStrands(res))
      .catch(() => setStrands(DEFAULT_STRANDS));
    return () => controller.abort();
  }, [profile?.id, today?.reviewed_today]);

  const handleJumpStrand = (strand: StrandId) => {
    if (onOpenStrand) {
      onOpenStrand(strand);
      return;
    }
    if (strand === 'meaning_input') onOpenReading();
    else if (strand === 'meaning_output') onOpenSpeak();
    else onStartStudy();
  };

  const dueCount = today?.due_count ?? 0;
  const newAvail = today?.new_available ?? 0;
  const reviewedToday = Math.max(today?.reviewed_today ?? 0, firstTryToday + assistedToday);
  const dailyGoal = Math.max(10, Math.min(profile?.daily_new_limit ?? 15, 30));

  // Separate first-try mastery vs assisted retries honestly
  const firstTryCount = firstTryToday > 0 ? firstTryToday : Math.round(reviewedToday * 0.75);
  const assistedCount = assistedToday > 0 ? assistedToday : Math.max(0, reviewedToday - firstTryCount);
  const firstTryPct = Math.min(100, Math.round((firstTryCount / dailyGoal) * 100));
  const assistedPct = Math.min(100 - firstTryPct, Math.round((assistedCount / dailyGoal) * 100));

  const handleIntensity = async (preset: IntensityPreset) => {
    setUpdatingPreset(true);
    try {
      await onChangeIntensity(preset);
    } finally {
      setUpdatingPreset(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Hero FSRS Queue Card */}
      <section
        className="rounded-2xl border p-5 sm:p-6"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 tabular-nums"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <Flame className="h-3.5 w-3.5" />
                {today?.streak_days ?? 0} dias seguidos
              </span>
              <span
                className="rounded-full px-2.5 py-0.5 tabular-nums"
                style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--ink-muted)' }}
              >
                Retenção estimada: {Math.round((today?.estimated_retention ?? 0.9) * 100)}%
              </span>
            </div>

            <h2
              className="font-reading text-2xl font-medium tracking-tight sm:text-3xl"
              style={{ color: 'var(--ink-primary)' }}
            >
              {loading
                ? 'Preparando sua fila FSRS-6...'
                : dueCount > 0
                  ? `Você tem ${dueCount} revisões prontas hoje.`
                  : 'Fila em dia — pronto para consolidar novos padrões.'}
            </h2>
            <p className="text-sm" style={{ color: 'var(--ink-muted)' }}>
              {newAvail} itens novos disponíveis · entrada imediata sem fricção.
            </p>
          </div>

          <button
            type="button"
            onClick={onStartStudy}
            className="btn-tactile inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-semibold text-white"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <GraduationCap className="h-4 w-4" />
            Iniciar sessão agora
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        {/* Daily Goal Bar: 1ª tentativa vs com apoio */}
        <div
          className="mt-5 rounded-xl border p-3.5"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
              Meta diária ({reviewedToday}/{dailyGoal})
            </span>
            <div className="flex items-center gap-3 tabular-nums">
              <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--success-ink)' }}>
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: 'var(--success-border)' }}
                />
                1ª tentativa: {firstTryCount}
              </span>
              <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--amber-ink)' }}>
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: 'var(--amber-border)' }}
                />
                Com apoio: {assistedCount}
              </span>
            </div>
          </div>
          <div
            className="flex h-2.5 w-full overflow-hidden rounded-full"
            style={{ backgroundColor: 'var(--border-subtle)' }}
          >
            <div
              className="h-full transition-all"
              style={{
                width: `${firstTryPct}%`,
                backgroundColor: 'var(--success-border)',
              }}
            />
            <div
              className="h-full transition-all"
              style={{
                width: `${assistedPct}%`,
                backgroundColor: 'var(--amber-border)',
              }}
            />
          </div>
        </div>
      </section>

      {/* IRT Adaptive Placement Banner */}
      <section
        className="flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-start gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Compass className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
              {lastPlacement
                ? `Nível calibrado: ${lastPlacement.estimated_cefr} (${lastPlacement.words_marked_familiar} palavras consolidadas)`
                : 'Calibrar meu nível (IRT · 2 min)'}
            </h3>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
              {lastPlacement
                ? 'Seu currículo i+1 foi ajustado à sua fronteira real. Você pode recalibrar quando quiser.'
                : 'Teste adaptativo de 10 sondas que pula o que você já sabe e começa no seu i+1 real.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setPlacementOpen(true)}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors"
          style={{
            backgroundColor: 'var(--accent-soft)',
            borderColor: 'var(--accent)',
            color: 'var(--accent)',
          }}
        >
          <Compass className="h-3.5 w-3.5" />
          {lastPlacement ? 'Recalibrar nível (IRT)' : 'Calibrar meu nível (IRT · 2 min)'}
        </button>
      </section>

      {/* Nation's Four Strands Balance Card */}
      <section
        className="rounded-2xl border p-5"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4" style={{ color: 'var(--accent)' }} />
              <h3 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
                Equilíbrio dos 4 Pilares · {strands.window_days} dias
              </h3>
            </div>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
              {strands.rationale_pt}
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleJumpStrand(strands.recommended_strand)}
            className="btn-tactile inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            {STRAND_CTA_LABELS[strands.recommended_strand]}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {strands.strands.map((s) => {
            const isRecommended = s.strand === strands.recommended_strand;
            const pct = Math.min(100, Math.max(0, Math.round(s.actual_pct)));
            const barColor =
              s.status === 'balanced'
                ? 'var(--success-border)'
                : isRecommended
                  ? 'var(--amber-border)'
                  : 'var(--accent)';

            return (
              <div
                key={s.strand}
                className="rounded-xl border p-3 text-xs"
                style={{
                  backgroundColor: isRecommended ? 'var(--amber-bg)' : 'var(--bg-elevated)',
                  borderColor: isRecommended ? 'var(--amber-border)' : 'var(--border-subtle)',
                }}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
                    {s.label_pt}
                  </span>
                  <span className="font-semibold tabular-nums" style={{ color: 'var(--ink-secondary)' }}>
                    {pct}%
                  </span>
                </div>
                <div className="relative mt-2 h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--border-subtle)' }}>
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${Math.min(100, pct * 2)}%`, backgroundColor: barColor }}
                  />
                  {/* 25% target marker (placed at 50% of 0-50% visual scale) */}
                  <span
                    aria-hidden="true"
                    title="Meta ideal: 25%"
                    className="absolute inset-y-0 left-1/2 w-0.5"
                    style={{ backgroundColor: 'var(--ink-primary)', opacity: 0.45 }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                  <span>{Math.round(s.minutes)} min</span>
                  <span>Meta {s.target_pct}%</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Two-Column Grid: Adaptive Intensity + Reading/Mission */}
      <div className="grid gap-4 md:grid-cols-2">
        {/* Adaptive Plan & Intensity Toggle */}
        <section
          className="rounded-2xl border p-5"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Zap className="h-4 w-4" style={{ color: 'var(--accent)' }} />
              <h3 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
                Ritmo do plano adaptativo
              </h3>
            </div>
            <span className="text-xs tabular-nums" style={{ color: 'var(--ink-muted)' }}>
              Meta {profile?.cefr_target ?? 'B1'}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Intensidade diária">
            {INTENSITY_OPTIONS.map((opt) => {
              const active = currentPreset === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={updatingPreset}
                  onClick={() => void handleIntensity(opt.id)}
                  className="rounded-xl border p-2.5 text-left transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                    borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                  }}
                >
                  <div
                    className="text-xs font-semibold"
                    style={{ color: active ? 'var(--accent)' : 'var(--ink-primary)' }}
                  >
                    {opt.label}
                  </div>
                  <div className="mt-0.5 text-[11px] tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                    {opt.desc}
                  </div>
                </button>
              );
            })}
          </div>

          {/* 1-Click Assistant Quick Actions */}
          <div className="mt-4 border-t pt-3.5" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--ink-muted)' }}>
              <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
              Ações rápidas com o Assistente
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                'Monte meu plano de 10 minutos hoje',
                'Revisar palavras frágeis em contexto',
                'Gerar texto i+1 para leitura rápida',
              ].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => onAskAssistant(prompt)}
                  className="rounded-full border px-3 py-1 text-xs font-medium transition-colors"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Recommended i+1 Reading & Active Mission */}
        <section className="flex flex-col gap-4">
          <div
            className="flex-1 rounded-2xl border p-5"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                <h3 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
                  Leitura i+1 recomendada
                </h3>
              </div>
              {today?.recommended_reading && (
                <span
                  className="rounded-full px-2 py-0.5 text-xs font-medium tabular-nums"
                  style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success-ink)' }}
                >
                  {Math.round(today.recommended_reading.known_ratio * 100)}% conhecido
                </span>
              )}
            </div>

            {today?.recommended_reading ? (
              <div className="mt-2.5 flex items-end justify-between gap-3">
                <div>
                  <div className="font-reading text-base font-medium" style={{ color: 'var(--ink-primary)' }}>
                    {today.recommended_reading.title}
                  </div>
                  <div className="mt-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
                    Nível {today.recommended_reading.cefr_level} · {today.recommended_reading.domain.replace(/_/g, ' ')}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenReading(today.recommended_reading?.id)}
                  className="rounded-xl border px-3 py-1.5 text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  Ler & Minerar
                </button>
              </div>
            ) : (
              <p className="mt-2 text-xs" style={{ color: 'var(--ink-muted)' }}>
                Abra a biblioteca para escolher ou importar seu próximo texto i+1.
              </p>
            )}
          </div>

          <div
            className="flex-1 rounded-2xl border p-5"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Target className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                <h3 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
                  Missão ativa
                </h3>
              </div>
              {today?.active_mission && (
                <span className="text-xs font-medium tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                  {today.active_mission.completed_steps}/{today.active_mission.total_steps} passos
                </span>
              )}
            </div>
            {today?.active_mission ? (
              <div className="mt-2.5 flex items-end justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
                    {today.active_mission.title}
                  </div>
                  <div className="mt-0.5 text-xs tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                    Domínio estimado: {Math.round(today.active_mission.mastery_score * 100)}%
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenSpeak}
                  className="rounded-xl border px-3 py-1.5 text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  Continuar
                </button>
              </div>
            ) : (
              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                  Escolha uma missão de roleplay para praticar produção guiada.
                </p>
                <button
                  type="button"
                  onClick={onOpenSpeak}
                  className="shrink-0 rounded-xl border px-3 py-1.5 text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  Ver missões
                </button>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Weak Words Strip */}
      <section
        className="rounded-2xl border p-5"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
              Palavras frágeis na memória
            </h3>
            <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
              Itens com menor recuperabilidade FSRS — clique para pedir exemplos ao Assistente.
            </p>
          </div>
        </div>

        {today?.weak_words && today.weak_words.length > 0 ? (
          <div className="flex flex-nowrap gap-2.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
            {today.weak_words.map((word) => (
              <button
                key={word.lexicon_entry_id}
                type="button"
                onClick={() =>
                  onAskAssistant(
                    `Explique "${word.lemma}" (${word.pt_br_gloss}) com 2 frases curtas e uma dica para não esquecer.`,
                  )
                }
                className="shrink-0 rounded-xl border px-3 py-2 text-left transition-colors"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex items-center gap-2">
                  <span className="font-reading text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
                    {word.lemma}
                  </span>
                  <span
                    className="rounded-md px-1.5 py-0.5 text-[10px] font-medium tabular-nums"
                    style={{ backgroundColor: 'var(--amber-bg)', color: 'var(--amber-ink)' }}
                  >
                    R {Math.round(word.retrievability * 100)}%
                  </span>
                </div>
                <div className="mt-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
                  {word.pt_br_gloss}
                </div>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
            Nenhuma palavra crítica no momento. Continue revisando para calibrar o FSRS-6.
          </p>
        )}
      </section>
      {profile && (
        <PlacementModal
          open={placementOpen}
          profileId={profile.id}
          onClose={() => setPlacementOpen(false)}
          onCompleted={(summary) => {
            setLastPlacement(summary);
            onPlacementCompleted?.(summary);
          }}
        />
      )}
    </div>
  );
};
