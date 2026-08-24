import { useCallback, useEffect, useRef, useState } from 'react';

import { cardsApi, type AnswerResponse, type CardResponse } from '../services/apiCards';
import { getApiErrorMessage, getApiErrorStatus } from '../services/apiErrors';
import { audioService } from '../services/audio';
import { statsService, type SettingsData, type StatsData } from '../services/stats';

interface UseStudySessionResult {
  attempts: number;
  currentCard: CardResponse | null;
  feedback: AnswerResponse | null;
  isSubmitting: boolean;
  loadingAudio: boolean;
  stats: StatsData | null;
  settings: SettingsData | null;
  refreshTrigger: number;
  handlePlaySentenceAudio: () => Promise<void>;
  handlePlayWordAudio: () => Promise<void>;
  handleSubmit: (answer: string) => Promise<void>;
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
  const [userHasInteracted, setUserHasInteracted] = useState(false);
  const nextCardTimeoutRef = useRef<number | null>(null);
  const retryLoadTimeoutRef = useRef<number | null>(null);
  const previousCardIdRef = useRef<string | null>(null);

  const clearPendingNextCardTimeout = useCallback(() => {
    if (nextCardTimeoutRef.current) {
      clearTimeout(nextCardTimeoutRef.current);
      nextCardTimeoutRef.current = null;
    }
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
    if (!userId) {
      setStats(null);
      return;
    }

    try {
      const statsData = await statsService.getBasicStats(userId);
      setStats(statsData);
    } catch {
      // Stats are best-effort; empty state handles the missing data.
    }
  }, [userId]);

  const loadSettings = useCallback(async () => {
    if (!userId) {
      setSettings(null);
      return;
    }

    try {
      const settingsData = await statsService.getSettings(userId);
      setSettings(settingsData);
    } catch {
      // Settings are best-effort; session counters degrade to skeletons.
    }
  }, [userId]);

  const loadNextCard = useCallback(async (excludeCardId?: string, retryCount = 0) => {
    const maxRetries = 3;
    const baseDelay = 1000;

    try {
      setCurrentCard(null);
      setIsSubmitting(true);
      setFeedback(null);
      setAttempts(0);
      setStartTime(Date.now());

      const card = await cardsApi.getNextCard(userId, excludeCardId);

      if (!card || !card.card_id || !card.sentence) {
        throw new Error('Invalid card response: missing required fields');
      }

      setCurrentCard(card);
    } catch {
      if (retryCount < maxRetries) {
        const delay = baseDelay * Math.pow(2, retryCount);
        clearPendingRetryTimeout();
        retryLoadTimeoutRef.current = window.setTimeout(() => {
          loadNextCard(excludeCardId, retryCount + 1);
          retryLoadTimeoutRef.current = null;
        }, delay);
        return;
      }

      setCurrentCard(null);
    } finally {
      setIsSubmitting(false);
    }
  }, [clearPendingRetryTimeout, userId]);

  const scheduleNextCardLoad = useCallback((cardId?: string) => {
    clearPendingNextCardTimeout();
    nextCardTimeoutRef.current = window.setTimeout(() => {
      loadNextCard(cardId);
      nextCardTimeoutRef.current = null;
    }, 1500);
  }, [clearPendingNextCardTimeout, loadNextCard]);

  const handleSubmit = useCallback(async (answer: string) => {
    if (!currentCard || isSubmitting) {
      return;
    }

    try {
      setIsSubmitting(true);
      const responseTime = Date.now() - startTime;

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
        userId
      );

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
      const status = getApiErrorStatus(error);
      const errorMessage = getApiErrorMessage(error, 'Erro ao enviar a resposta');

      setFeedback({
        correct: false,
        correct_answer: status ? `Erro ${status}: ${errorMessage}` : `Erro: ${errorMessage}`,
        sentence_full: currentCard.sentence || '',
        quality: 0,
        next_review_at: new Date().toISOString(),
      });

      clearPendingNextCardTimeout();
    } finally {
      setIsSubmitting(false);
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
      audioService.playFromUrl(currentCard.audio_sentence_url).catch(() => {
        // Autoplay pode ser bloqueado pelo navegador; usuário pode tocar manualmente.
      });
    }
  }, [currentCard?.audio_sentence_url, currentCard?.card_id, userHasInteracted]);

  useEffect(() => {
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
      audioService.clearCache();
      clearPendingNextCardTimeout();
      clearPendingRetryTimeout();
      document.removeEventListener('click', handleUserInteraction);
      document.removeEventListener('keydown', handleUserInteraction);
      document.removeEventListener('touchstart', handleUserInteraction);
    };
  }, [clearPendingNextCardTimeout, clearPendingRetryTimeout, loadNextCard, loadSettings, loadStats]);

  return {
    attempts,
    currentCard,
    feedback,
    isSubmitting,
    loadingAudio,
    stats,
    settings,
    refreshTrigger,
    handlePlaySentenceAudio,
    handlePlayWordAudio,
    handleSubmit,
  };
};
