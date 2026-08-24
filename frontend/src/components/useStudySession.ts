import { useCallback, useEffect, useRef, useState } from 'react';

import { cardsApi, type AnswerResponse, type CardResponse } from '../services/apiCards';
import { getApiErrorMessage, getApiErrorStatus } from '../services/apiErrors';
import { audioService } from '../services/audio';
import { statsService, type SettingsData, type StatsData } from '../services/stats';

const AUTO_ADVANCE_MS = 3500;
const AUTO_ADVANCE_STORAGE_KEY = 'wb-auto-advance-enabled';

interface UseStudySessionResult {
  attempts: number;
  currentCard: CardResponse | null;
  feedback: AnswerResponse | null;
  isSubmitting: boolean;
  loadingAudio: boolean;
  isAutoPlayingAudio: boolean;
  stats: StatsData | null;
  settings: SettingsData | null;
  refreshTrigger: number;
  loadError: string | null;
  submitError: string | null;
  autoAdvanceCountdown: number | null;
  autoAdvanceProgressPercent: number | null;
  isAutoAdvanceEnabled: boolean;
  handlePlaySentenceAudio: () => Promise<void>;
  handlePlayWordAudio: () => Promise<void>;
  handleSubmit: (answer: string) => Promise<void>;
  handleRetryLoad: () => void;
  clearSubmitError: () => void;
  handleAdvanceNow: () => void;
  handleToggleAutoAdvance: () => void;
}

export const useStudySession = (userId?: string): UseStudySessionResult => {
  const [currentCard, setCurrentCard] = useState<CardResponse | null>(null);
  const [feedback, setFeedback] = useState<AnswerResponse | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [startTime, setStartTime] = useState<number>(Date.now());
  const [stats, setStats] = useState<StatsData | null>(null);
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [autoAdvanceCountdown, setAutoAdvanceCountdown] = useState<number | null>(null);
  const [autoAdvanceProgressPercent, setAutoAdvanceProgressPercent] = useState<number | null>(null);
  const [isAutoAdvanceEnabled, setIsAutoAdvanceEnabled] = useState(() => {
    try {
      const stored = localStorage.getItem(AUTO_ADVANCE_STORAGE_KEY);
      return stored === null ? true : stored === 'true';
    } catch {
      return true;
    }
  });
  const [isAutoPlayingAudio, setIsAutoPlayingAudio] = useState(false);
  const [userHasInteracted, setUserHasInteracted] = useState(false);
  const nextCardTimeoutRef = useRef<number | null>(null);
  const retryLoadTimeoutRef = useRef<number | null>(null);
  const countdownIntervalRef = useRef<number | null>(null);
  const previousCardIdRef = useRef<string | null>(null);
  const mountedRef = useRef(false);
  const loadRequestRef = useRef(0);
  const statsRequestRef = useRef(0);
  const settingsRequestRef = useRef(0);
  const cardLoadInFlightRef = useRef(false);
  const cardRequestAbortRef = useRef<AbortController | null>(null);
  const submitRequestAbortRef = useRef<AbortController | null>(null);
  const autoAudioAbortRef = useRef<AbortController | null>(null);

  const clearPendingNextCardTimeout = useCallback(() => {
    if (nextCardTimeoutRef.current) {
      clearTimeout(nextCardTimeoutRef.current);
      nextCardTimeoutRef.current = null;
    }
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
    setAutoAdvanceCountdown(null);
    setAutoAdvanceProgressPercent(null);
  }, []);

  const clearPendingRetryTimeout = useCallback(() => {
    if (retryLoadTimeoutRef.current) {
      clearTimeout(retryLoadTimeoutRef.current);
      retryLoadTimeoutRef.current = null;
    }
  }, []);

  const playAudioUrl = useCallback(async (audioUrl?: string) => {
    if (!audioUrl) return;

    try {
      setLoadingAudio(true);
      await audioService.playFromUrl(audioUrl);
    } catch {
      // Audio failure is surfaced via a transient pill in the session UI (Fase D).
    } finally {
      setLoadingAudio(false);
    }
  }, []);

  const loadStats = useCallback(async () => {
    const requestId = ++statsRequestRef.current;
    if (!userId) {
      setStats(null);
      return;
    }

    try {
      const statsData = await statsService.getBasicStats(userId);
      if (mountedRef.current && requestId === statsRequestRef.current) setStats(statsData);
    } catch {
      // Stats are best-effort; empty state handles the missing data.
    }
  }, [userId]);

  const loadSettings = useCallback(async () => {
    const requestId = ++settingsRequestRef.current;
    if (!userId) {
      setSettings(null);
      return;
    }

    try {
      const settingsData = await statsService.getSettings(userId);
      if (mountedRef.current && requestId === settingsRequestRef.current) setSettings(settingsData);
    } catch {
      // Settings are best-effort; session counters degrade to skeletons.
    }
  }, [userId]);

  const loadNextCard = useCallback(async (excludeCardId?: string, retryCount = 0) => {
    if (cardLoadInFlightRef.current) return;
    cardLoadInFlightRef.current = true;
    const requestId = ++loadRequestRef.current;
    cardRequestAbortRef.current?.abort();
    const requestAbort = new AbortController();
    cardRequestAbortRef.current = requestAbort;
    const maxRetries = 3;
    const baseDelay = 1000;

    try {
      setCurrentCard(null);
      setLoadError(null);
      setIsSubmitting(true);
      setFeedback(null);
      setSubmitError(null);
      setAttempts(0);
      setStartTime(Date.now());

      const card = await cardsApi.getNextCard(userId, excludeCardId, requestAbort.signal);

      if (!mountedRef.current || requestId !== loadRequestRef.current) return;

      if (!card || !card.card_id || !card.sentence) {
        throw new Error('Invalid card response: missing required fields');
      }

      setCurrentCard(card);
    } catch (error) {
      if (!mountedRef.current || requestId !== loadRequestRef.current || requestAbort.signal.aborted) return;
      if (retryCount < maxRetries) {
        const delay = baseDelay * Math.pow(2, retryCount);
        clearPendingRetryTimeout();
        retryLoadTimeoutRef.current = window.setTimeout(() => {
          loadNextCard(excludeCardId, retryCount + 1);
          retryLoadTimeoutRef.current = null;
        }, delay);
        return;
      }

      const status = getApiErrorStatus(error);
      const message = getApiErrorMessage(error, 'Não foi possível carregar a atividade.');
      setLoadError(status ? `Erro ${status}: ${message}` : message);
      setCurrentCard(null);
    } finally {
      if (cardRequestAbortRef.current === requestAbort) cardRequestAbortRef.current = null;
      cardLoadInFlightRef.current = false;
      if (mountedRef.current && requestId === loadRequestRef.current) setIsSubmitting(false);
    }
  }, [clearPendingRetryTimeout, userId]);

  const scheduleNextCardLoad = useCallback((cardId?: string) => {
    clearPendingNextCardTimeout();
    if (!isAutoAdvanceEnabled) return;
    const totalMs = AUTO_ADVANCE_MS;
    setAutoAdvanceCountdown(Math.ceil(totalMs / 1000));
    setAutoAdvanceProgressPercent(100);
    const startTime = Date.now();
    countdownIntervalRef.current = window.setInterval(() => {
      const elapsed = Date.now() - startTime;
      const remaining = Math.max(0, Math.ceil((totalMs - elapsed) / 1000));
      setAutoAdvanceCountdown(remaining > 0 ? remaining : null);
      setAutoAdvanceProgressPercent(Math.max(0, ((totalMs - elapsed) / totalMs) * 100));
      if (remaining <= 0 && countdownIntervalRef.current) {
        clearInterval(countdownIntervalRef.current);
        countdownIntervalRef.current = null;
      }
    }, 200);
    nextCardTimeoutRef.current = window.setTimeout(() => {
      if (countdownIntervalRef.current) {
        clearInterval(countdownIntervalRef.current);
        countdownIntervalRef.current = null;
      }
      setAutoAdvanceCountdown(null);
      setAutoAdvanceProgressPercent(null);
      loadNextCard(cardId);
      nextCardTimeoutRef.current = null;
    }, totalMs);
  }, [clearPendingNextCardTimeout, isAutoAdvanceEnabled, loadNextCard]);

  const handleSubmit = useCallback(async (answer: string) => {
    if (!currentCard || isSubmitting) {
      return;
    }

    try {
      setSubmitError(null);
      setIsSubmitting(true);
      const responseTime = Date.now() - startTime;

      submitRequestAbortRef.current?.abort();
      const submitAbort = new AbortController();
      submitRequestAbortRef.current = submitAbort;
      const submittedCardId = currentCard.card_id;
      const response = await cardsApi.submitAnswer(
        currentCard.card_id,
        {
          answer,
          response_time_ms: responseTime,
          attempts: attempts + 1,
          hints_used: 0,
          mode: 'spec4',
          task_type: 'gap_recall',
        },
        userId,
        submitAbort.signal
      );

      if (!mountedRef.current || submitAbort.signal.aborted || currentCard.card_id !== submittedCardId) return;

      setFeedback(response);
      setAttempts((prev) => prev + 1);

      loadStats();
      setRefreshTrigger((prev) => prev + 1);

      if (response.correct === true) {
        scheduleNextCardLoad(currentCard.card_id);
      } else {
        clearPendingNextCardTimeout();
      }
    } catch (error) {
      if (!mountedRef.current || submitRequestAbortRef.current?.signal.aborted) return;
      const status = getApiErrorStatus(error);
      const errorMessage = getApiErrorMessage(error, 'Não foi possível enviar a resposta. Tente novamente.');
      setSubmitError(status ? `Erro ${status}: ${errorMessage}` : errorMessage);
      clearPendingNextCardTimeout();
    } finally {
      submitRequestAbortRef.current = null;
      if (mountedRef.current) setIsSubmitting(false);
    }
  }, [attempts, clearPendingNextCardTimeout, currentCard, isSubmitting, loadStats, scheduleNextCardLoad, startTime, userId]);

  const handlePlayWordAudio = useCallback(async () => {
    await playAudioUrl(currentCard?.audio_word_url);
  }, [currentCard?.audio_word_url, playAudioUrl]);

  const handlePlaySentenceAudio = useCallback(async () => {
    await playAudioUrl(currentCard?.audio_sentence_url);
  }, [currentCard?.audio_sentence_url, playAudioUrl]);

  useEffect(() => {
    if (!currentCard?.card_id) {
      return;
    }

    const currentCardId = currentCard.card_id;
    const previousCardId = previousCardIdRef.current;
    previousCardIdRef.current = currentCardId;

    if (currentCard.audio_sentence_url && userHasInteracted && currentCardId !== previousCardId) {
      autoAudioAbortRef.current?.abort();
      const audioAbort = new AbortController();
      autoAudioAbortRef.current = audioAbort;
      setIsAutoPlayingAudio(true);
      audioService
        .playFromUrlAndWaitEnded(currentCard.audio_sentence_url, 60000, audioAbort.signal)
        .catch(() => {})
        .finally(() => {
          if (autoAudioAbortRef.current === audioAbort) {
            autoAudioAbortRef.current = null;
            if (mountedRef.current) setIsAutoPlayingAudio(false);
          }
        });
    }
  }, [currentCard?.audio_sentence_url, currentCard?.card_id, userHasInteracted]);

  useEffect(() => {
    mountedRef.current = true;
    loadNextCard();
    loadStats();
    loadSettings();

    const handleUserInteraction = () => {
      setUserHasInteracted(true);
    };

    document.addEventListener('click', handleUserInteraction, { once: true });
    document.addEventListener('keydown', handleUserInteraction, { once: true });
    document.addEventListener('touchstart', handleUserInteraction, { once: true });

    return () => {
      mountedRef.current = false;
      loadRequestRef.current += 1;
      statsRequestRef.current += 1;
      settingsRequestRef.current += 1;
      cardLoadInFlightRef.current = false;
      cardRequestAbortRef.current?.abort();
      submitRequestAbortRef.current?.abort();
      autoAudioAbortRef.current?.abort();
      audioService.clearCache();
      clearPendingNextCardTimeout();
      clearPendingRetryTimeout();
      document.removeEventListener('click', handleUserInteraction);
      document.removeEventListener('keydown', handleUserInteraction);
      document.removeEventListener('touchstart', handleUserInteraction);
    };
  }, [clearPendingNextCardTimeout, clearPendingRetryTimeout, loadNextCard, loadSettings, loadStats]);

  const handleRetryLoad = useCallback(() => {
    setLoadError(null);
    loadNextCard();
  }, [loadNextCard]);

  const clearSubmitError = useCallback(() => setSubmitError(null), []);

  const handleAdvanceNow = useCallback(() => {
    if (cardLoadInFlightRef.current || isSubmitting) return;
    clearPendingNextCardTimeout();
    if (currentCard?.card_id) {
      loadNextCard(currentCard.card_id);
    } else {
      loadNextCard();
    }
  }, [clearPendingNextCardTimeout, currentCard?.card_id, isSubmitting, loadNextCard]);

  const handleToggleAutoAdvance = useCallback(() => {
    setIsAutoAdvanceEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(AUTO_ADVANCE_STORAGE_KEY, String(next));
      } catch {
        // localStorage pode estar indisponível (modo privado/SSR)
      }
      if (!next) {
        clearPendingNextCardTimeout();
      }
      return next;
    });
  }, [clearPendingNextCardTimeout]);

  return {
    attempts,
    currentCard,
    feedback,
    isSubmitting,
    loadingAudio,
    isAutoPlayingAudio,
    stats,
    settings,
    refreshTrigger,
    loadError,
    submitError,
    autoAdvanceCountdown,
    autoAdvanceProgressPercent,
    isAutoAdvanceEnabled,
    handlePlaySentenceAudio,
    handlePlayWordAudio,
    handleSubmit,
    handleRetryLoad,
    clearSubmitError,
    handleAdvanceNow,
    handleToggleAutoAdvance,
  };
};
