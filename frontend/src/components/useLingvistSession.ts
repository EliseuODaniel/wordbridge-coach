import { useCallback, useEffect, useRef, useState } from 'react';

import { cardsApi, type LingvistCardResponse, type AnswerResponse } from '../services/apiCards';
import { getApiErrorMessage, getApiErrorStatus } from '../services/apiErrors';
import { audioService } from '../services/audio';
import { strings } from '../content/strings';

interface UseLingvistSessionResult {
  attempts: number;
  audioError: string | null;
  currentCard: LingvistCardResponse | null;
  errorMessage: string | null;
  feedback: AnswerResponse | null;
  hintLevel: number;
  isInputLocked: boolean;
  isPlayingAudio: boolean;
  isSubmitting: boolean;
  handlePlaySentenceAudio: () => Promise<void>;
  handlePlayWordAudio: () => Promise<void>;
  handleRetryLoad: () => Promise<void>;
  handleSubmit: (answer: string) => Promise<void>;
  handleSkipAudio: () => Promise<void>;
  handleUserEdit: () => void;
}

export const useLingvistSession = (userId?: string): UseLingvistSessionResult => {
  const [currentCard, setCurrentCard] = useState<LingvistCardResponse | null>(null);
  const [feedback, setFeedback] = useState<AnswerResponse | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [startTime, setStartTime] = useState<number>(Date.now());
  const [hintLevel, setHintLevel] = useState(0);
  const [isInputLocked, setIsInputLocked] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const requestEpochRef = useRef(0);
  const audioAbortRef = useRef<AbortController | null>(null);
  const cardRequestAbortRef = useRef<AbortController | null>(null);
  const submitRequestAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(false);

  const resetRoundState = useCallback(() => {
    setCurrentCard(null);
    setFeedback(null);
    setErrorMessage(null);
    setAttempts(0);
    setHintLevel(0);
    setIsInputLocked(false);
    setIsPlayingAudio(false);
    setAudioError(null);
    setStartTime(Date.now());
  }, []);

  const preloadCardAudio = useCallback((card: LingvistCardResponse) => {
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

      const card = await cardsApi.getNextLingvistCard(userId, excludeCardId, requestAbort.signal);

      if (!mountedRef.current || requestEpoch !== requestEpochRef.current) {
        return;
      }

      if (!card || !card.card_id || !card.sentence) {
        throw new Error('Invalid card response');
      }

      setCurrentCard(card);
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

  const handleUserEdit = useCallback(() => {
    setFeedback(null);
    setErrorMessage(null);
  }, []);

  const handlePlayWordAudio = useCallback(async () => {
    await playAudioUrl(
      currentCard?.audio_word_url,
      strings.audio.unavailableWord,
      strings.audio.failedWord
    );
  }, [currentCard?.audio_word_url, playAudioUrl]);

  const handlePlaySentenceAudio = useCallback(async () => {
    await playAudioUrl(
      currentCard?.audio_sentence_url,
      strings.audio.unavailableSentence,
      strings.audio.failedSentence
    );
  }, [currentCard?.audio_sentence_url, playAudioUrl]);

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

      const response = await cardsApi.submitAnswer(
        submittedCard.card_id,
        {
          answer,
          response_time_ms: responseTime,
          attempts: attempts + 1,
          hints_used: hintLevel,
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
      const newAttemptCount = attempts + 1;
      setAttempts(newAttemptCount);

      if (response.correct) {
        setIsInputLocked(true);

        if (submittedCard.audio_sentence_url) {
          const audioAbort = new AbortController();
          audioAbortRef.current?.abort();
          audioAbortRef.current = audioAbort;
          setIsPlayingAudio(true);

          await audioService.playFromUrlAndWaitEnded(
            submittedCard.audio_sentence_url,
            60000,
            audioAbort.signal
          );

          if (audioAbortRef.current === audioAbort) {
            audioAbortRef.current = null;
          }
        }

        if (mountedRef.current && requestEpoch === requestEpochRef.current) {
          setIsPlayingAudio(false);
          await loadNextCard(submittedCard.card_id);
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
  }, [attempts, currentCard, hintLevel, isInputLocked, isSubmitting, loadNextCard, startTime, userId]);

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
  }, []);

  return {
    attempts,
    audioError,
    currentCard,
    errorMessage,
    feedback,
    hintLevel,
    isInputLocked,
    isPlayingAudio,
    isSubmitting,
    handlePlaySentenceAudio,
    handlePlayWordAudio,
    handleRetryLoad: async () => {
      setErrorMessage(null);
      await loadNextCard();
    },
    handleSubmit,
    handleSkipAudio,
    handleUserEdit,
  };
};
