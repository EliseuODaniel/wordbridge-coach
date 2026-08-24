/** Main Study Session Component */

import React from 'react';
import { strings } from '../content/strings';
import CardDisplay from './CardDisplay';
import AnswerInput from './AnswerInput';
import FeedbackMessage from './FeedbackMessage';
import SessionCounter from './SessionCounter';
import InsightsSection from './InsightsSection';
import LearningContextPanel from './LearningContextPanel';
import CompetencyPanel from './CompetencyPanel';
import ContentContextBadges from './ContentContextBadges';
import { useStudySession } from './useStudySession';
import SessionHeader from './SessionHeader';
import ErrorState from './ui/ErrorState';
import EmptyState from './ui/EmptyState';
import { LoadingState } from './ui/LoadingState';
import type { TrainingMode } from './trainingModes';

interface StudySessionProps {
  userId?: string;
  onModeChange?: (mode: TrainingMode) => void;
  onExit?: () => void;
}

const StudySession: React.FC<StudySessionProps> = ({ userId, onModeChange, onExit }) => {
  const {
    attempts,
    currentCard,
    feedback,
    isSubmitting,
    loadingAudio,
    isAutoPlayingAudio,
    loadError,
    stats,
    settings,
    refreshTrigger,
    submitError,
    autoAdvanceCountdown,
    autoAdvanceProgressPercent,
    isAutoAdvanceEnabled,
    handlePlaySentenceAudio,
    handlePlayWordAudio,
    handleRetryLoad,
    handleSubmit,
    clearSubmitError,
    handleAdvanceNow,
    handleToggleAutoAdvance,
  } = useStudySession(userId);

  
  return (
    <div className="relative min-h-screen">
      <SessionHeader
        activeMode="spec4"
        title="Revisão guiada"
        description="Recuperação ativa • repetição espaçada • contexto"
        onModeChange={onModeChange}
        onExit={onExit}
      />
      <main className="relative mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8" data-testid="study-container">
        {/* Meta diária concluída — celebração (E4) */}
        {stats && settings && stats.new_cards_today >= settings.daily_new_limit && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-400/20 bg-emerald-400/10 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex size-8 items-center justify-center rounded-xl bg-emerald-400/15 text-emerald-200" aria-hidden="true">✓</span>
              <div>
                <p className="text-sm font-semibold text-emerald-100">Meta do dia concluída!</p>
                <p className="text-xs text-emerald-200/70">Você já viu {stats.new_cards_today} palavras novas hoje. Continue revisando ou troque de modo.</p>
              </div>
            </div>
            {currentCard?.learning_context?.next_mode_hint && (
              <span className="status-pill border-emerald-400/20 bg-emerald-400/10 text-emerald-200">
                Próximo: {currentCard.learning_context.next_mode_hint}
              </span>
            )}
          </div>
        )}

        {stats && settings && (
          <SessionCounter
            stats={stats}
            dailyNewLimit={settings.daily_new_limit}
          />
        )}

        {loadError ? (
          <ErrorState
            title={strings.session.spec4.errorLoad}
            description={loadError}
            onRetry={handleRetryLoad}
          />
        ) : currentCard ? (
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
            <section className="space-y-5">
              <CardDisplay
                card={currentCard}
                onPlayWordAudio={handlePlayWordAudio}
                onPlaySentenceAudio={handlePlaySentenceAudio}
                loadingAudio={loadingAudio}
              />
              {isAutoPlayingAudio && (
                <div className="flex items-center gap-2 rounded-xl border border-teal-400/20 bg-teal-400/10 px-3 py-2 text-xs text-teal-100" aria-live="polite">
                  <span className="size-2 animate-pulse rounded-full bg-teal-400" aria-hidden="true" />
                  {strings.session.spec4.playingAudio}
                </div>
              )}
              <div className="surface-card p-4 sm:p-5">
                <p className="mb-3 text-center text-xs font-semibold uppercase tracking-[0.16em] text-gray-500">Complete a lacuna</p>
                <AnswerInput
                  key={`${currentCard.card_id}:${feedback?.correct ? 'resolved' : 'active'}`}
                  onSubmit={handleSubmit}
                  isSubmitting={isSubmitting}
                  placeholder="Digite a palavra que falta"
                  feedback={feedback ? {
                    correct: feedback.correct,
                    correctAnswer: feedback.correct_answer
                  } : null}
                  cardId={currentCard?.card_id}
                />
              </div>
              {submitError && (
                <div role="alert" className="flex items-center gap-3 rounded-2xl border border-red-400/25 bg-red-400/10 p-4">
                  <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-red-400/15 font-bold text-red-200">!</span>
                  <p className="min-w-0 flex-1 text-sm text-red-100">{submitError}</p>
                  <button type="button" onClick={clearSubmitError} className="btn btn-secondary min-h-9 shrink-0 px-3 text-xs">
                    Dispensar
                  </button>
                </div>
              )}
              {feedback && (
                <FeedbackMessage
                  feedback={{ correct: feedback.correct, correctAnswer: feedback.correct_answer, sentenceFull: feedback.sentence_full, quality: feedback.quality, nextReview: feedback.next_review_at }}
                  hint={currentCard.grammar_hint}
                  attempts={attempts}
                />
              )}
              {feedback?.correct && (
                <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5">
                  {isAutoAdvanceEnabled && autoAdvanceCountdown !== null ? (
                    <>
                      <div className="h-1.5 min-w-20 flex-1 overflow-hidden rounded-full bg-white/[0.07]" aria-hidden="true">
                        <div
                          className="h-full rounded-full bg-primary-400 transition-all duration-200"
                          style={{ width: `${autoAdvanceProgressPercent ?? 0}%` }}
                        />
                      </div>
                      <span className="text-xs tabular-nums text-gray-400" aria-live="polite">
                        Próximo em {autoAdvanceCountdown}s
                      </span>
                    </>
                  ) : isAutoAdvanceEnabled ? (
                    <span className="text-xs text-gray-400">Avançando…</span>
                  ) : (
                    <span className="text-xs text-gray-400">Avanço automático pausado</span>
                  )}
                  <div className="ml-auto flex items-center gap-2">
                    <button type="button" onClick={handleAdvanceNow} disabled={isSubmitting} className="btn btn-primary min-h-9 px-3 text-xs">
                      {strings.session.spec4.skipAdvance}
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleAutoAdvance}
                      className="btn btn-secondary min-h-9 px-3 text-xs"
                      aria-pressed={!isAutoAdvanceEnabled}
                    >
                      {isAutoAdvanceEnabled ? 'Pausar' : 'Retomar'} auto-avanço
                    </button>
                  </div>
                </div>
              )}
            </section>

            <aside className="space-y-4 xl:sticky xl:top-28" aria-label="Contexto pedagógico">
              <LearningContextPanel context={currentCard.learning_context} />
              <CompetencyPanel competency={currentCard.competency} />
              <ContentContextBadges context={currentCard.content_context} />
            </aside>
          </div>
        ) : isSubmitting ? (
          <LoadingState label="Preparando a próxima atividade…" />
        ) : (
          <EmptyState
            title="Nenhuma atividade disponível"
            description="Volte mais tarde ou troque de modo para continuar praticando."
          />
        )}

        <div data-testid="insights-container">
          <InsightsSection
            userId={userId!}
            cardId={currentCard?.card_id}
            wordId={currentCard?.word_id}
            refreshTrigger={refreshTrigger}
          />
        </div>

        <div className="mt-8 text-center text-xs text-gray-500">
          <p>Pressione <kbd className="mx-1 rounded-md border border-white/10 bg-white/[0.05] px-2 py-1 font-mono text-gray-300">Enter</kbd> para conferir</p>
        </div>
      </main>
    </div>
  );
};

export default StudySession;
