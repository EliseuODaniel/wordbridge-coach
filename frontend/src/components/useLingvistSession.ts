import { useCallback, useEffect, useRef, useState } from 'react';

import { cardsApi, type PracticeCardResponse, type AnswerResponse, type HelpKind } from '../services/apiCards';
import { getApiErrorMessage, getApiErrorStatus } from '../services/apiErrors';
import { audioService } from '../services/audio';
import { strings } from '../content/strings';

interface UseLingvistSessionResult {
  autoAdvanceProgress: number;
  insightsRefreshTrigger: number;
  attempts: number;
  audioError: string | null;
  currentCard: PracticeCardResponse | null;
  errorMessage: string | null;
  feedback: AnswerResponse | null;
  hintLevel: number;
  isInputLocked: boolean;
  isAutoAdvancePaused: boolean;
  isPlayingAudio: boolean;
  isRoundComplete: boolean;
  isSubmitting: boolean;
  handlePlaySentenceAudio: () => Promise<void>;
  handlePlayWordAudio: () => Promise<void>;
  handleRevealTranslations: () => void;
  handleRetryLoad: () => Promise<void>;
  handleNextCard: () => Promise<void>;
  handleToggleAutoAdvance: () => void;
  handleSubmit: (answer: string) => Promise<void>;
  handleSkipAudio: () => Promise<void>;
  handleUserEdit: () => void;
}

const AUTO_ADVANCE_DELAY_MS = 3000;
const AUTO_ADVANCE_TICK_MS = 50;

export const useLingvistSession = (userId?: string): UseLingvistSessionResult => {
  const [currentCard, setCurrentCard] = useState<PracticeCardResponse | null>(null);
  const [feedback, setFeedback] = useState<AnswerResponse | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [startTime, setStartTime] = useState<number>(Date.now());
  const [hintLevel, setHintLevel] = useState(0);
  const [helpKinds, setHelpKinds] = useState<HelpKind[]>([]);
  const [isInputLocked, setIsInputLocked] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [isRoundComplete, setIsRoundComplete] = useState(false);
  const [isAutoAdvancePaused, setIsAutoAdvancePaused] = useState(false);
  const [autoAdvanceProgress, setAutoAdvanceProgress] = useState(1);
  const [insightsRefreshTrigger, setInsightsRefreshTrigger] = useState(0);
  const [audioError, setAudioError] = useState<string | null>(null);
  const autoAdvanceRemainingMsRef = useRef(AUTO_ADVANCE_DELAY_MS);
  const requestEpochRef = useRef(0);
  const audioAbortRef = useRef<AbortController | null>(null);
  const cardRequestAbortRef = useRef<AbortController | null>(null);
  const submitRequestAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(false);

  const recordHelp = useCallback((kind: HelpKind) => {
    setHelpKinds((current) => current.includes(kind) ? current : [...current, kind]);
  }, []);

  const handleRevealTranslations = useCallback(() => {
    recordHelp('word_translation');
    recordHelp('sentence_translation');
  }, [recordHelp]);

  const resetRoundState = useCallback(() => {
    setCurrentCard(null);
    setFeedback(null);
    setErrorMessage(null);
    setAttempts(0);
    setHintLevel(0);
    setHelpKinds([]);
    setIsInputLocked(false);
    setIsPlayingAudio(false);
    setIsRoundComplete(false);
    setIsAutoAdvancePaused(false);
    autoAdvanceRemainingMsRef.current = AUTO_ADVANCE_DELAY_MS;
    setAutoAdvanceProgress(1);
    setAudioError(null);
    setStartTime(Date.now());
  }, []);

  const preloadCardAudio = useCallback((card: PracticeCardResponse) => {
    if (card.audio_word_url) {
      audioService.preloadFromUrl(card.audio_word_url).catch(() => {});
    }

    if (card.audio_sentence_url) {
      audioService.preloadFromUrl(card.audio_sentence_url).catch(() => {});
    }
  }, []);

  const playAudioUrl = useCallback(
    async (
      audioUrl: string | undefined,
      unavailableMessage: string,
      failedMessage: string
    ) => {
      if (!audioUrl) {
        setAudioError(unavailableMessage);
        return;
      }

      setAudioError(null);

      try {
        await audioService.playFromUrl(audioUrl);
      } catch {
        setAudioError(failedMessage);
      }
    },
    []
  );

  const loadNextCard = useCallback(async (excludeCardId?: string) => {
    const requestEpoch = ++requestEpochRef.current;
    cardRequestAbortRef.current?.abort();
    const requestAbort = new AbortController();
    cardRequestAbortRef.current = requestAbort;
    try {
      resetRoundState();

      const card = await cardsApi.getNextPracticeCard(userId, excludeCardId, requestAbort.signal);

      if (!mountedRef.current || requestEpoch !== requestEpochRef.current) {
        return;
      }

      if (!card || !card.card_id || !card.sentence) {
        throw new Error('Invalid card response');
      }

      setCurrentCard(card);
      if (card.learning_phase === 'learning' || card.learning_phase === 'relearning') {
        setHelpKinds(['word_translation', 'sentence_translation']);
      }
      preloadCardAudio(card);
    } catch (error) {
      if (!mountedRef.current || requestEpoch !== requestEpochRef.current || requestAbort.signal.aborted) {
        return;
      }
      const status = getApiErrorStatus(error);
      const message = getApiErrorMessage(error, 'Não foi possível carregar a atividade. Tente novamente.');

      setErrorMessage(status ? `Erro ${status}: ${message}` : message);
      setCurrentCard(null);
    } finally {
      if (cardRequestAbortRef.current === requestAbort) cardRequestAbortRef.current = null;
      if (mountedRef.current && requestEpoch === requestEpochRef.current) setIsSubmitting(false);
    }
  }, [preloadCardAudio, resetRoundState, userId]);

  useEffect(() => {
    if (!isRoundComplete || isAutoAdvancePaused || !currentCard) return;

    const startedAt = performance.now();
    const startingRemainingMs = autoAdvanceRemainingMsRef.current;
    let completed = false;

    const updateProgress = () => {
      const elapsedMs = performance.now() - startedAt;
      const remainingMs = Math.max(0, startingRemainingMs - elapsedMs);
      autoAdvanceRemainingMsRef.current = remainingMs;
      setAutoAdvanceProgress(remainingMs / AUTO_ADVANCE_DELAY_MS);
    };

    updateProgress();
    const intervalId = window.setInterval(updateProgress, AUTO_ADVANCE_TICK_MS);
    const timeoutId = window.setTimeout(() => {
      completed = true;
      autoAdvanceRemainingMsRef.current = 0;
      setAutoAdvanceProgress(0);
      void loadNextCard(currentCard.card_id);
    }, startingRemainingMs);

    return () => {
      window.clearInterval(intervalId);
      window.clearTimeout(timeoutId);
      if (!completed) {
        autoAdvanceRemainingMsRef.current = Math.max(
          0,
          startingRemainingMs - (performance.now() - startedAt)
        );
      }
    };
  }, [currentCard, isAutoAdvancePaused, isRoundComplete, loadNextCard]);

  const handleUserEdit = useCallback(() => {
    setFeedback(null);
    setErrorMessage(null);
  }, []);

  const handlePlayWordAudio = useCallback(async () => {
    recordHelp('word_audio');
    await playAudioUrl(
      currentCard?.audio_word_url,
      strings.audio.unavailableWord,
      strings.audio.failedWord
    );
  }, [currentCard?.audio_word_url, playAudioUrl, recordHelp]);

  const handlePlaySentenceAudio = useCallback(async () => {
    recordHelp('sentence_audio');
    await playAudioUrl(
      currentCard?.audio_sentence_url,
      strings.audio.unavailableSentence,
      strings.audio.failedSentence
    );
  }, [currentCard?.audio_sentence_url, playAudioUrl, recordHelp]);

  const handleSubmit = useCallback(async (answer: string) => {
    if (!currentCard || isSubmitting || isInputLocked) {
      return;
    }

    const submittedCard = currentCard;
    const requestEpoch = requestEpochRef.current;

    try {
      setIsSubmitting(true);
      submitRequestAbortRef.current?.abort();
      const submitAbort = new AbortController();
      submitRequestAbortRef.current = submitAbort;
      const responseTime = Date.now() - startTime;
      const progressiveHelp: HelpKind[] = [];
      if (hintLevel >= 1) progressiveHelp.push('length_hint');
      if (hintLevel >= 2) progressiveHelp.push('letter_hint');
      if (hintLevel >= 4) progressiveHelp.push('word_translation');
      if (hintLevel >= 5) progressiveHelp.push('sentence_translation');
      if (hintLevel >= 6) progressiveHelp.push('answer_reveal');
      const submittedHelpKinds = [...new Set([...helpKinds, ...progressiveHelp])];

      const response = await cardsApi.submitAnswer(
        submittedCard.card_id,
        {
          answer,
          sentence_id: submittedCard.sentence_id,
          response_time_ms: responseTime,
          attempts: attempts + 1,
          hints_used: hintLevel,
          help_kinds: submittedHelpKinds,
          mode: 'lingvist',
          task_type: 'cloze_completion',
        },
        userId,
        submitAbort.signal
      );

      if (!mountedRef.current || requestEpoch !== requestEpochRef.current || submitAbort.signal.aborted) {
        return;
      }

      setFeedback(response);
      setInsightsRefreshTrigger((current) => current + 1);
      const newAttemptCount = attempts + 1;
      setAttempts(newAttemptCount);

      if (response.correct) {
        setIsInputLocked(true);

        if (submittedCard.audio_sentence_url) {
          const audioAbort = new AbortController();
          audioAbortRef.current?.abort();
          audioAbortRef.current = audioAbort;
          setIsPlayingAudio(true);

          try {
            await audioService.playFromUrlAndWaitEnded(
              submittedCard.audio_sentence_url,
              60000,
              audioAbort.signal
            );
          } catch {
            if (!audioAbort.signal.aborted) {
              setAudioError(strings.audio.failedSentence);
            }
          }

          if (audioAbortRef.current === audioAbort) {
            audioAbortRef.current = null;
          }
        }

        if (mountedRef.current && requestEpoch === requestEpochRef.current) {
          setIsPlayingAudio(false);
          setIsRoundComplete(true);
        }
      } else {
        const maxHintLevel = 6;
        setHintLevel(Math.min(newAttemptCount, maxHintLevel));
      }
    } catch {
      if (
        mountedRef.current
        && requestEpoch === requestEpochRef.current
        && !submitRequestAbortRef.current?.signal.aborted
      ) {
        setErrorMessage('Não foi possível enviar a resposta. Tente novamente.');
      }
    } finally {
      if (mountedRef.current && requestEpoch === requestEpochRef.current) {
        setIsSubmitting(false);
        setIsPlayingAudio(false);
      }
      submitRequestAbortRef.current = null;
    }
  }, [attempts, currentCard, helpKinds, hintLevel, isInputLocked, isSubmitting, startTime, userId]);

  useEffect(() => {
    mountedRef.current = true;
    loadNextCard();
    return () => {
      mountedRef.current = false;
      requestEpochRef.current += 1;
      cardRequestAbortRef.current?.abort();
      cardRequestAbortRef.current = null;
      submitRequestAbortRef.current?.abort();
      submitRequestAbortRef.current = null;
      audioAbortRef.current?.abort();
      audioAbortRef.current = null;
      audioService.stopCurrentAudio();
    };
  }, [loadNextCard]);

  const handleSkipAudio = useCallback(async () => {
    audioAbortRef.current?.abort();
    audioAbortRef.current = null;
    audioService.stopCurrentAudio();
    setIsPlayingAudio(false);
    setIsRoundComplete(true);
  }, []);

  return {
    autoAdvanceProgress,
    insightsRefreshTrigger,
    attempts,
    audioError,
    currentCard,
    errorMessage,
    feedback,
    hintLevel,
    isInputLocked,
    isAutoAdvancePaused,
    isPlayingAudio,
    isRoundComplete,
    isSubmitting,
    handlePlaySentenceAudio,
    handlePlayWordAudio,
    handleRevealTranslations,
    handleRetryLoad: async () => {
      setErrorMessage(null);
      await loadNextCard();
    },
    handleNextCard: async () => {
      if (currentCard) await loadNextCard(currentCard.card_id);
    },
    handleToggleAutoAdvance: () => setIsAutoAdvancePaused((paused) => !paused),
    handleSubmit,
    handleSkipAudio,
    handleUserEdit,
  };
};
