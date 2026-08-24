/** Main Study Session Component */

import React from 'react';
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
    loadError,
    stats,
    settings,
    refreshTrigger,
    submitError,
    handlePlaySentenceAudio,
    handlePlayWordAudio,
    handleRetryLoad,
    handleSubmit,
    clearSubmitError,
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
        {stats && settings && (
          <SessionCounter
            stats={stats}
            dailyNewLimit={settings.daily_new_limit}
          />
        )}

        {loadError ? (
          <ErrorState
            title="Não foi possível carregar a atividade"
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
