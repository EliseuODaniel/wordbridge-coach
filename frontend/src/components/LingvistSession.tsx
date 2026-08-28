/** Compact adaptive cloze study session. */

import React from 'react';
import { strings } from '../content/strings';
import InlineGapInput from './InlineGapInput';
import HintPanel from './HintPanel';
import LearningContextPanel from './LearningContextPanel';
import { useLingvistSession } from './useLingvistSession';
import SpeakingPractice from './SpeakingPractice';
import CompetencyPanel from './CompetencyPanel';
import ContentContextBadges from './ContentContextBadges';
import InsightsSection from './InsightsSection';
import SessionHeader from './SessionHeader';
import InfoTooltip from './InfoTooltip';
import GrammarBadge from './GrammarBadge';
import PracticeTranslationCue from './PracticeTranslationCue';
import type { TrainingMode } from './trainingModes';


interface LingvistSessionProps {
  userId?: string;
  onExit?: () => void;
  onModeChange?: (mode: TrainingMode) => void;
}


const LingvistSession: React.FC<LingvistSessionProps> = ({ userId, onExit, onModeChange }) => {
  const [supportPanelState, setSupportPanelState] = React.useState<{ cardId: string; expanded: boolean } | null>(null);
  const {
    autoAdvanceProgress,
    attempts,
    audioError,
    currentCard,
    errorMessage,
    feedback,
    hintLevel,
    insightsRefreshTrigger,
    isPlayingAudio,
    isRoundComplete,
    isInputLocked,
    isAutoAdvancePaused,
    isSubmitting,
    handlePlaySentenceAudio,
    handlePlayWordAudio,
    handleNextCard,
    handleToggleAutoAdvance,
    handleRevealTranslations,
    handleRetryLoad,
    handleSkipAudio,
    handleSubmit,
    handleUserEdit,
  } = useLingvistSession(userId);

  const phaseLabels = {
    learning: 'Aprendendo',
    relearning: 'Reaprendendo',
    reviewing: 'Revisando',
    consolidating: 'Consolidando',
  } as const;
  const guidedPhase = currentCard?.learning_phase === 'learning' || currentCard?.learning_phase === 'relearning';
  const explicitSupportState = currentCard && supportPanelState?.cardId === currentCard.card_id
    ? supportPanelState.expanded
    : null;
  const supportPanelExpanded = currentCard
    ? explicitSupportState ?? (guidedPhase || hintLevel >= 4)
    : false;
  const sentenceTranslationVisible = supportPanelExpanded
    && (explicitSupportState === true || guidedPhase || hintLevel >= 5);

  const handleToggleSupportPanel = () => {
    if (!currentCard) return;
    const nextExpanded = !supportPanelExpanded;
    setSupportPanelState({ cardId: currentCard.card_id, expanded: nextExpanded });
    if (nextExpanded) handleRevealTranslations();
  };

  return (
    <div className="relative min-h-screen" data-testid="study-container">
      <SessionHeader
        activeMode="practice"
        title={strings.session.practice.title}
        description={strings.session.practice.subtitle}
        onModeChange={onModeChange}
        onExit={onExit}
      />

      <main className="adaptive-frame relative py-4 sm:py-5">
        {currentCard ? (
          <div className="space-y-4">
            <section className="surface-card flex flex-wrap items-center gap-3 px-4 py-3" aria-label="Progresso da sessão">
              <div className="min-w-0 flex-1">
                <div className="mb-1.5 flex items-center justify-between gap-3 text-[11px] text-gray-500">
                  <span>Progresso da sessão</span>
                  <strong className="font-semibold tabular-nums text-gray-300">{currentCard.micro_progress.current} / {currentCard.micro_progress.total}</strong>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-teal-300 to-primary-400 transition-all duration-300"
                    style={{ width: `${currentCard.micro_progress.total > 0 ? Math.min(100, Math.max(0, (currentCard.micro_progress.current / currentCard.micro_progress.total) * 100)) : 0}%` }}
                    role="progressbar"
                    aria-label="Progresso da sessão"
                    aria-valuemin={0}
                    aria-valuemax={currentCard.micro_progress.total}
                    aria-valuenow={currentCard.micro_progress.current}
                  />
                </div>
              </div>
              <span className="status-pill whitespace-nowrap">{currentCard.micro_progress.new_words} novas</span>
              <InfoTooltip label="Sobre o progresso">O microciclo equilibra palavras novas e revisões para manter a sessão curta e previsível.</InfoTooltip>
            </section>

            <div
              className="grid items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_360px] min-[2200px]:grid-cols-[minmax(0,1fr)_400px]"
              data-testid="practice-layout"
            >
              <section className="space-y-4">
                <article className="surface-panel p-4 sm:p-5 min-[1800px]:p-7">
                  <header className="flex flex-wrap items-center gap-2 border-b border-white/[0.07] pb-3">
                    <span className="status-pill border-emerald-400/20 bg-emerald-400/10 text-emerald-200">
                      {phaseLabels[currentCard.learning_phase]}
                    </span>
                    <span className="ml-auto text-[11px] text-gray-500">Digite e pressione Enter</span>
                  </header>

                  <div className="py-6 sm:py-7 min-[1800px]:py-10">
                    <InlineGapInput
                      key={currentCard.card_id}
                      sentence={currentCard.sentence}
                      gap={currentCard.gap}
                      correctAnswer={currentCard.correct_answer}
                      onSubmit={handleSubmit}
                      onUserEdit={handleUserEdit}
                      disabled={isSubmitting || isPlayingAudio || isInputLocked}
                      isCorrect={feedback?.correct === true}
                      isIncorrect={feedback?.correct === false}
                    />
                    <div className="mt-5 flex justify-center sm:justify-start" aria-label={strings.session.practice.grammarLabel}>
                      <GrammarBadge
                        grammarHint={currentCard.grammar_tag_pt !== 'UNK' ? currentCard.grammar_tag_pt : 'palavra'}
                        className="rounded-xl border-white/10 bg-white/[0.045] px-3 py-2 text-gray-300"
                      />
                    </div>

                    <PracticeTranslationCue
                      wordTranslation={currentCard.word_translation_pt}
                      sentenceTranslation={currentCard.sentence_translation_pt}
                      expanded={supportPanelExpanded}
                      showSentenceTranslation={sentenceTranslationVisible}
                      onToggle={handleToggleSupportPanel}
                    />
                  </div>

                  <footer className="flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-3">
                    <p className="min-w-0 flex-1 text-xs text-gray-500">
                      {guidedPhase ? 'Apoios entram no agendamento.' : 'Tente primeiro sem ajuda.'}
                    </p>
                    {supportPanelExpanded && (
                      <>
                        <button onClick={handlePlayWordAudio} className="btn btn-secondary min-h-10 px-3 text-xs" disabled={isPlayingAudio}>{strings.session.practice.audioWord}</button>
                        <button onClick={handlePlaySentenceAudio} className="btn btn-secondary min-h-10 px-3 text-xs" disabled={isPlayingAudio}>{strings.session.practice.audioSentence}</button>
                      </>
                    )}
                  </footer>
                </article>

                <HintPanel
                  correctAnswer={currentCard.correct_answer}
                  hintLevel={hintLevel}
                />

                {feedback && (
                  <div className={`flex items-center gap-3 rounded-2xl border p-3 ${feedback.correct ? 'border-emerald-400/25 bg-emerald-400/10' : 'border-red-400/25 bg-red-400/10'}`}>
                    <span className={`inline-flex size-9 shrink-0 items-center justify-center rounded-xl font-bold ${feedback.correct ? 'bg-emerald-400/15 text-emerald-200' : 'bg-red-400/15 text-red-200'}`}>
                      {feedback.correct ? '✓' : '×'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className={`text-sm font-semibold ${feedback.correct ? 'text-emerald-100' : 'text-red-100'}`}>
                        {feedback.correct ? 'Correto!' : 'Tente novamente'}
                      </div>
                      {!feedback.correct && <div className="text-xs text-gray-400">Tentativa {attempts} · nível de pista {hintLevel}</div>}
                    </div>
                    {isPlayingAudio && (
                      <>
                        <span className="status-pill">reproduzindo áudio</span>
                        <button type="button" onClick={handleSkipAudio} className="btn btn-secondary min-h-9 shrink-0 px-3 text-xs">
                          {strings.session.practice.skipAudio}
                        </button>
                      </>
                    )}
                    {feedback.correct && (
                      <>
                        {isRoundComplete && (
                          <div className="flex w-32 shrink-0 flex-col gap-1" role="status" aria-live="polite">
                            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-gray-400">
                              {isAutoAdvancePaused ? 'avanço pausado' : 'próxima frase'}
                            </span>
                            <div
                              className="h-1.5 overflow-hidden rounded-full bg-white/[0.09]"
                              role="progressbar"
                              aria-label="Tempo até a próxima frase"
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-valuenow={Math.round(autoAdvanceProgress * 100)}
                              aria-valuetext={isAutoAdvancePaused ? 'Avanço automático pausado' : 'Avanço automático em andamento'}
                              data-testid="auto-advance-progress"
                            >
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-teal-300 to-primary-400 transition-[width] duration-100 ease-linear"
                                style={{ width: `${autoAdvanceProgress * 100}%` }}
                                aria-hidden="true"
                              />
                            </div>
                          </div>
                        )}
                        <button type="button" onClick={handleToggleAutoAdvance} className="btn btn-secondary min-h-9 shrink-0 px-3 text-xs">
                          {isAutoAdvancePaused ? 'Retomar avanço' : 'Pausar avanço'}
                        </button>
                        {isRoundComplete && (
                          <button type="button" onClick={handleNextCard} className="btn btn-primary min-h-9 shrink-0 px-4 text-xs">
                            Próxima agora
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}

                {errorMessage && (
                  <div className="flex items-center gap-3 rounded-2xl border border-amber-400/25 bg-amber-400/10 p-3 text-sm text-amber-100">
                    <span className="font-bold">!</span><span className="min-w-0 flex-1">{errorMessage}</span>
                  </div>
                )}

                {audioError && (
                  <div className="flex items-center gap-3 rounded-2xl border border-orange-400/20 bg-orange-400/10 p-3 text-xs text-orange-100">
                    Áudio indisponível nesta tentativa.
                    <InfoTooltip label="Detalhes do erro de áudio">{audioError}</InfoTooltip>
                  </div>
                )}

                {feedback?.correct && (
                  <SpeakingPractice
                    key={currentCard.card_id}
                    expectedText={currentCard.sentence.replace('___', currentCard.correct_answer)}
                  />
                )}

                <div data-testid="insights-container">
                  <InsightsSection
                    userId={userId!}
                    cardId={currentCard.card_id}
                    wordId={currentCard.word_id}
                    refreshTrigger={insightsRefreshTrigger}
                  />
                </div>
              </section>

              <aside className="grid gap-3 md:grid-cols-3 2xl:sticky 2xl:top-24 2xl:grid-cols-1" aria-label="Contexto da atividade">
                <LearningContextPanel context={currentCard.learning_context} />
                <CompetencyPanel competency={currentCard.competency} />
                <ContentContextBadges context={currentCard.content_context} />
              </aside>

            </div>
          </div>
        ) : (
          <div className="surface-panel py-20 text-center">
            {errorMessage ? (
              <>
                <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-red-400/10 text-xl font-bold text-red-200">!</div>
                <h2 className="text-lg font-semibold text-white">Não foi possível carregar a atividade</h2>
                <p className="mx-auto mt-2 max-w-md text-sm text-gray-400">{errorMessage}</p>
                <button onClick={handleRetryLoad} className="btn btn-primary mt-5">Tentar novamente</button>
              </>
            ) : (
              <>
                <div className="mx-auto mb-5 size-11 animate-spin rounded-full border-2 border-white/10 border-t-primary-400" />
                <p className="text-sm text-gray-400">Preparando a próxima frase…</p>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
};


export default LingvistSession;
