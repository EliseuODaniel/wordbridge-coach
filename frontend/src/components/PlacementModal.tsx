import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Compass, Sparkles, X } from 'lucide-react';
import { api } from '../services/api';
import type {
  PlacementAnswerResponse,
  PlacementProbe,
  PlacementSummary,
} from '../types/contracts';

interface PlacementModalProps {
  open: boolean;
  profileId: string;
  onClose: () => void;
  onCompleted?: (summary: PlacementSummary) => void;
}

const formatThetaPrecision = (se: number): number => {
  // SE typically starts around ~1.0-1.2 and converges toward ~0.30-0.35
  const clamped = Math.max(0.25, Math.min(1.25, se));
  return Math.round(((1.25 - clamped) / (1.25 - 0.25)) * 100);
};

export const PlacementModal: React.FC<PlacementModalProps> = ({
  open,
  profileId,
  onClose,
  onCompleted,
}) => {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [probe, setProbe] = useState<PlacementProbe | null>(null);
  const [questionNumber, setQuestionNumber] = useState(1);
  const [totalQuestions, setTotalQuestions] = useState(10);
  const [theta, setTheta] = useState(0);
  const [se, setSe] = useState(1.0);
  const [estimatedCefr, setEstimatedCefr] = useState('A2');

  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [lastFeedback, setLastFeedback] = useState<PlacementAnswerResponse | null>(null);
  const [summary, setSummary] = useState<PlacementSummary | null>(null);

  const questionStartedRef = useRef<number>(Date.now());

  const startDiagnostic = useCallback(async () => {
    setLoading(true);
    setError(null);
    setSummary(null);
    setLastFeedback(null);
    setSelectedOption(null);
    try {
      const res = await api.startPlacement(profileId);
      setSessionId(res.session_id);
      setProbe(res.probe);
      setQuestionNumber(res.question_number);
      setTotalQuestions(res.total_questions || 10);
      setTheta(res.theta);
      setSe(res.se);
      setEstimatedCefr(res.estimated_cefr);
      questionStartedRef.current = Date.now();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível iniciar a calibração IRT agora.',
      );
    } finally {
      setLoading(false);
    }
  }, [profileId]);

  useEffect(() => {
    if (!open) return;
    void startDiagnostic();
  }, [open, startDiagnostic]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleSubmitOption = async (option: string) => {
    if (!sessionId || !probe || submitting || lastFeedback) return;
    setSelectedOption(option);
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.answerPlacement({
        session_id: sessionId,
        probe_id: probe.probe_id,
        selected_option: option,
        latency_ms: Math.max(200, Date.now() - questionStartedRef.current),
      });
      setTheta(res.theta);
      setSe(res.se);
      setEstimatedCefr(res.estimated_cefr);
      setLastFeedback(res);
      if (res.completed && res.summary) {
        setSummary(res.summary);
        onCompleted?.(res.summary);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao registrar resposta de calibração.',
      );
      setSelectedOption(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdvance = () => {
    if (!lastFeedback) return;
    if (lastFeedback.completed && lastFeedback.summary) {
      setSummary(lastFeedback.summary);
      return;
    }
    if (lastFeedback.next_probe) {
      setProbe(lastFeedback.next_probe);
      setQuestionNumber(lastFeedback.question_number);
      setTotalQuestions(lastFeedback.total_questions || totalQuestions);
      setSelectedOption(null);
      setLastFeedback(null);
      questionStartedRef.current = Date.now();
    }
  };

  if (!open) return null;

  const precisionPct = formatThetaPrecision(se);
  const progressPct = Math.min(100, Math.round((questionNumber / Math.max(1, totalQuestions)) * 100));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Calibração adaptativa de nível (IRT)"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border p-5 shadow-2xl sm:p-6"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Compass className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-semibold" style={{ color: 'var(--ink-primary)' }}>
                Calibração Adaptativa (IRT · 2 min)
              </h2>
              <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                Encontra sua fronteira real i+1 sem repetir o que você já domina.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar calibração IRT"
            className="rounded-lg p-1.5"
            style={{ color: 'var(--ink-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Live IRT Telemetry Bar */}
        {!loading && !error && (
          <div
            className="mb-4 space-y-2 rounded-2xl border p-3.5 text-xs"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
              <div className="flex items-center gap-2">
                <span
                  className="rounded-full px-2.5 py-0.5 font-semibold"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  CEFR estimado: {summary?.estimated_cefr ?? estimatedCefr}
                </span>
                <span style={{ color: 'var(--ink-muted)' }}>
                  θ = {theta.toFixed(2)} · Precisão {precisionPct}%
                </span>
              </div>
              {!summary && (
                <span className="font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  Questão {questionNumber} de {totalQuestions}
                </span>
              )}
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--border-subtle)' }}
            >
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${summary ? 100 : Math.max(progressPct, precisionPct)}%`,
                  backgroundColor: 'var(--accent)',
                }}
              />
            </div>
          </div>
        )}

        {loading && (
          <div className="py-10 text-center text-sm" style={{ color: 'var(--ink-muted)' }}>
            Preparando sondas adaptativas IRT...
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="space-y-3 rounded-2xl border p-4 text-xs"
            style={{
              backgroundColor: 'var(--amber-bg)',
              borderColor: 'var(--amber-border)',
              color: 'var(--amber-ink)',
            }}
          >
            <p className="font-semibold">{error}</p>
            <button
              type="button"
              onClick={() => void startDiagnostic()}
              className="rounded-xl border px-3 py-1.5 font-semibold"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--amber-border)',
                color: 'var(--ink-primary)',
              }}
            >
              Tentar novamente
            </button>
          </div>
        )}

        {/* Final Frontier Summary */}
        {!loading && summary && (
          <div className="space-y-4" data-testid="placement-summary">
            <div
              className="rounded-2xl border p-4"
              style={{
                backgroundColor: 'var(--success-bg)',
                borderColor: 'var(--success-border)',
                color: 'var(--success-ink)',
              }}
            >
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide">
                <CheckCircle2 className="h-4 w-4" />
                Fronteira i+1 calibrada · Nível {summary.estimated_cefr}
              </div>
              <p className="mt-2 text-sm font-medium leading-relaxed">
                {summary.words_marked_familiar} palavras básicas consolidadas — você já começa no seu i+1 real.
              </p>
              {summary.rationale_pt && (
                <p className="mt-1.5 text-xs leading-relaxed opacity-90">
                  {summary.rationale_pt}
                </p>
              )}
            </div>

            {summary.weakest_domains.length > 0 && (
              <div
                className="rounded-2xl border p-3.5 text-xs"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
                  Foco prioritário detectado
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {summary.weakest_domains.map((domain) => (
                    <span
                      key={domain}
                      className="rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
                      style={{
                        backgroundColor: 'var(--bg-card)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--ink-secondary)',
                      }}
                    >
                      {domain.replace(/_/g, ' ')}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="btn-tactile inline-flex items-center gap-1.5 rounded-2xl px-5 py-2.5 text-sm font-semibold text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <Sparkles className="h-4 w-4" />
                Começar no meu nível {summary.estimated_cefr}
              </button>
            </div>
          </div>
        )}

        {/* Active Probe Question */}
        {!loading && !summary && probe && (
          <div className="space-y-4">
            <div
              className="rounded-2xl border p-4"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="mb-1.5 flex items-center justify-between text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                <span>Faixa: {probe.rank_band}</span>
                <span>{probe.skill_code.replace(/_/g, ' ')}</span>
              </div>
              <p className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                {probe.prompt_en}
              </p>
              <p
                className="font-reading mt-2 text-lg leading-relaxed"
                style={{ color: 'var(--ink-primary)' }}
              >
                {probe.sentence_en}
              </p>
              {probe.pt_br_hint && (
                <p className="mt-1.5 text-xs italic" style={{ color: 'var(--ink-muted)' }}>
                  Dica: {probe.pt_br_hint}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {probe.options.map((opt, idx) => {
                const isSelected = selectedOption === opt;
                const isCorrectOpt = lastFeedback && opt === lastFeedback.correct_option;
                const isWrongSelected = lastFeedback && isSelected && !lastFeedback.correct;

                let bg = 'var(--bg-card)';
                let border = 'var(--border-subtle)';
                let text = 'var(--ink-primary)';

                if (isCorrectOpt) {
                  bg = 'var(--success-bg)';
                  border = 'var(--success-border)';
                  text = 'var(--success-ink)';
                } else if (isWrongSelected) {
                  bg = 'var(--amber-bg)';
                  border = 'var(--amber-border)';
                  text = 'var(--amber-ink)';
                } else if (isSelected) {
                  bg = 'var(--accent-soft)';
                  border = 'var(--accent)';
                }

                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={submitting || Boolean(lastFeedback)}
                    onClick={() => void handleSubmitOption(opt)}
                    className="choice-tactile flex items-center gap-2.5 rounded-2xl border px-3.5 py-3 text-left text-sm font-medium"
                    style={{ backgroundColor: bg, borderColor: border, color: text }}
                  >
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border font-mono text-xs tabular-nums"
                      style={{ borderColor: 'var(--border-subtle)', color: 'var(--ink-muted)' }}
                    >
                      {idx + 1}
                    </span>
                    <span>{opt}</span>
                  </button>
                );
              })}
            </div>

            {lastFeedback && !lastFeedback.completed && (
              <div
                role="status"
                className="space-y-2.5 rounded-2xl border p-3.5 text-xs"
                style={{
                  backgroundColor: lastFeedback.correct ? 'var(--success-bg)' : 'var(--amber-bg)',
                  borderColor: lastFeedback.correct ? 'var(--success-border)' : 'var(--amber-border)',
                  color: lastFeedback.correct ? 'var(--success-ink)' : 'var(--amber-ink)',
                }}
              >
                <div className="font-bold uppercase tracking-wide">
                  {lastFeedback.correct
                    ? 'Resposta precisa!'
                    : `Forma natural: ${lastFeedback.correct_option}`}
                </div>
                <p className="leading-relaxed">{lastFeedback.explanation_pt}</p>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleAdvance}
                    className="btn-tactile inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    Próxima sonda
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
