import { useCallback, useEffect, useRef, useState } from 'react';

import { strings } from '../content/strings';
import { cardsApi, type AnswerResponse, type PracticeCardResponse } from '../services/apiCards';
import { getApiErrorMessage } from '../services/apiErrors';
import { audioService } from '../services/audio';

export const useListeningSession = (userId?: string) => {
  const [card, setCard] = useState<PracticeCardResponse | null>(null);
  const [answer, setAnswer] = useState('');
  const [feedback, setFeedback] = useState<AnswerResponse | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [stimulusPlays, setStimulusPlays] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startedAtRef = useRef(Date.now());
  const mountedRef = useRef(false);
  const epochRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);
  const submitAbortRef = useRef<AbortController | null>(null);
  const audioAbortRef = useRef<AbortController | null>(null);

  const load = useCallback(async (excludeCardId?: string) => {
    const epoch = ++epochRef.current;
    loadAbortRef.current?.abort();
    const abort = new AbortController();
    loadAbortRef.current = abort;
    audioAbortRef.current?.abort();
    audioService.stopCurrentAudio();
    setCard(null);
    setAnswer('');
    setFeedback(null);
    setAttempts(0);
    setStimulusPlays(0);
    setIsPlaying(false);
    setError(null);
    startedAtRef.current = Date.now();
    try {
      const next = await cardsApi.getNextPracticeCard(userId, excludeCardId, abort.signal);
      if (!mountedRef.current || abort.signal.aborted || epoch !== epochRef.current) return;
      setCard(next);
      void audioService.preloadFromUrl(next.audio_sentence_url);
    } catch (loadError) {
      if (!mountedRef.current || abort.signal.aborted || epoch !== epochRef.current) return;
      setError(getApiErrorMessage(loadError, strings.session.listening.loadError));
    } finally {
      if (loadAbortRef.current === abort) loadAbortRef.current = null;
    }
  }, [userId]);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      epochRef.current += 1;
      loadAbortRef.current?.abort();
      submitAbortRef.current?.abort();
      audioAbortRef.current?.abort();
      audioService.stopCurrentAudio();
    };
  }, [load]);

  const play = useCallback(async () => {
    if (!card?.audio_sentence_url || isPlaying) return;
    const epoch = epochRef.current;
    const abort = new AbortController();
    audioAbortRef.current?.abort();
    audioAbortRef.current = abort;
    setIsPlaying(true);
    setError(null);
    try {
      await audioService.playFromUrlAndWaitEnded(card.audio_sentence_url, 60_000, abort.signal);
      if (!abort.signal.aborted && mountedRef.current && epoch === epochRef.current) {
        setStimulusPlays((count) => count + 1);
      }
    } catch {
      if (!abort.signal.aborted && mountedRef.current) setError(strings.audio.failedSentence);
    } finally {
      if (audioAbortRef.current === abort) audioAbortRef.current = null;
      if (mountedRef.current && epoch === epochRef.current) setIsPlaying(false);
    }
  }, [card?.audio_sentence_url, isPlaying]);

  const submit = useCallback(async () => {
    if (!card || !answer.trim() || stimulusPlays < 1 || isSubmitting || feedback?.correct) return;
    const epoch = epochRef.current;
    submitAbortRef.current?.abort();
    const abort = new AbortController();
    submitAbortRef.current = abort;
    setIsSubmitting(true);
    setError(null);
    try {
      const response = await cardsApi.submitAnswer(card.card_id, {
        answer: answer.trim(),
        sentence_id: card.sentence_id,
        response_time_ms: Date.now() - startedAtRef.current,
        attempts: attempts + 1,
        hints_used: 0,
        help_kinds: [],
        mode: 'listening',
        task_type: 'listening_cloze',
        stimulus_plays: stimulusPlays,
      }, userId, abort.signal);
      if (!mountedRef.current || abort.signal.aborted || epoch !== epochRef.current) return;
      setAttempts((count) => count + 1);
      setFeedback(response);
      if (!response.correct) setAnswer('');
    } catch (submitError) {
      if (!abort.signal.aborted && mountedRef.current) {
        setError(getApiErrorMessage(submitError, 'Não foi possível conferir a resposta.'));
      }
    } finally {
      if (submitAbortRef.current === abort) submitAbortRef.current = null;
      if (mountedRef.current && epoch === epochRef.current) setIsSubmitting(false);
    }
  }, [answer, attempts, card, feedback?.correct, isSubmitting, stimulusPlays, userId]);

  return {
    answer,
    attempts,
    card,
    error,
    feedback,
    isPlaying,
    isSubmitting,
    stimulusPlays,
    load,
    play,
    setAnswer,
    submit,
  };
};
