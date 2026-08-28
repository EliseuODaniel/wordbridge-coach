import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { strings } from '../content/strings';
import { audioService } from '../services/audio';
import { cardsApi, type PracticeCardResponse } from '../services/apiCards';
import { speechApi, type SpeechAssessment, type SpeechCapabilities } from '../services/apiSpeech';
import { analyzeAudioBlob, type AcousticProfile } from '../services/acousticProfile';
import ErrorState from './ui/ErrorState';
import LoadingState from './ui/LoadingState';
import SessionHeader from './SessionHeader';
import type { TrainingMode } from './trainingModes';
import { useSpeechRecorder } from './useSpeechRecorder';

interface SpeakingLabSessionProps {
  userId: string;
  onExit: () => void;
  onModeChange?: (mode: TrainingMode) => void;
}

const fillGap = (card: PracticeCardResponse): string => (
  `${card.sentence.slice(0, card.gap.start)}${card.correct_answer}${card.sentence.slice(card.gap.end)}`
);

const languageFromCard = (card: PracticeCardResponse): string => {
  try {
    return new URL(card.audio_sentence_url, window.location.origin).searchParams.get('lang') || 'en';
  } catch {
    return 'en';
  }
};

const clarityCopy = {
  clear: {
    ...strings.session.speaking.clarity.clear,
    className: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-100',
  },
  mostly_clear: {
    ...strings.session.speaking.clarity.mostlyClear,
    className: 'border-amber-400/25 bg-amber-400/10 text-amber-100',
  },
  try_again: {
    ...strings.session.speaking.clarity.tryAgain,
    className: 'border-rose-400/25 bg-rose-400/10 text-rose-100',
  },
} as const;

const SpeakingLabSession = ({ userId, onExit, onModeChange }: SpeakingLabSessionProps) => {
  const [card, setCard] = useState<PracticeCardResponse | null>(null);
  const [capabilities, setCapabilities] = useState<SpeechCapabilities | null>(null);
  const [assessment, setAssessment] = useState<SpeechAssessment | null>(null);
  const [acousticProfile, setAcousticProfile] = useState<AcousticProfile | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [isLoadingCard, setIsLoadingCard] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isAssessing, setIsAssessing] = useState(false);
  const [localConsent, setLocalConsent] = useState(false);
  const [assessmentAttempts, setAssessmentAttempts] = useState(0);
  const [referencePlays, setReferencePlays] = useState(0);
  const cardRequestRef = useRef<AbortController | null>(null);
  const assessmentRequestRef = useRef<AbortController | null>(null);
  const {
    elapsedSeconds,
    isRecording,
    recorderError,
    recording,
    recordingUrl,
    resetRecording,
    startRecording,
    stopRecording,
  } = useSpeechRecorder(capabilities?.max_duration_seconds ?? 30);

  const expectedText = useMemo(() => card ? fillGap(card) : '', [card]);
  const language = useMemo(() => card ? languageFromCard(card) : 'en', [card]);

  const loadCard = useCallback(async (excludeCardId?: string) => {
    cardRequestRef.current?.abort();
    assessmentRequestRef.current?.abort();
    const controller = new AbortController();
    cardRequestRef.current = controller;
    setIsLoadingCard(true);
    setLoadError(null);
    setSpeechError(null);
    setAssessment(null);
    setAcousticProfile(null);
    setAssessmentAttempts(0);
    setReferencePlays(0);
    setIsAssessing(false);
    resetRecording();
    audioService.stopCurrentAudio();
    try {
      const nextCard = await cardsApi.getNextPracticeCard(userId, excludeCardId, controller.signal);
      if (!controller.signal.aborted) setCard(nextCard);
    } catch {
      if (!controller.signal.aborted) setLoadError(strings.session.speaking.loadError);
    } finally {
      if (!controller.signal.aborted) setIsLoadingCard(false);
    }
  }, [resetRecording, userId]);

  useEffect(() => {
    void loadCard();
    const controller = new AbortController();
    speechApi.capabilities(controller.signal)
      .then(setCapabilities)
      .catch(() => setCapabilities(null));
    return () => {
      controller.abort();
      cardRequestRef.current?.abort();
      assessmentRequestRef.current?.abort();
      audioService.stopCurrentAudio();
    };
  }, [loadCard]);

  const playReference = async (rate = 1) => {
    if (!card?.audio_sentence_url) return;
    setSpeechError(null);
    setReferencePlays((count) => count + 1);
    setIsPlaying(true);
    try {
      await audioService.playFromUrlAndWaitEnded(card.audio_sentence_url, 60_000, undefined, rate);
    } catch {
      setSpeechError(strings.audio.failedSentence);
    } finally {
      setIsPlaying(false);
    }
  };

  const analyzeRecording = async () => {
    if (!recording || !expectedText || !card) return;
    if (!capabilities?.available) {
      setSpeechError(strings.session.speaking.asrUnavailable);
      return;
    }
    setLocalConsent(true);
    setSpeechError(null);
    setIsAssessing(true);
    const controller = new AbortController();
    assessmentRequestRef.current?.abort();
    assessmentRequestRef.current = controller;
    const attemptNumber = assessmentAttempts + 1;
    try {
      const [result, localProfile] = await Promise.all([
        speechApi.assess(
          recording,
          expectedText,
          language,
          {
            userId,
            cardId: card.card_id,
            sentenceId: card.sentence_id,
            attemptNumber,
            referencePlays,
          },
          controller.signal,
        ),
        analyzeAudioBlob(recording, expectedText.trim().split(/\s+/).length).catch(() => null),
      ]);
      if (!controller.signal.aborted) {
        setAssessmentAttempts(attemptNumber);
        setAssessment(result);
        setAcousticProfile(localProfile);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setSpeechError(error instanceof Error ? error.message : strings.session.speaking.assessFailed);
      }
    } finally {
      if (!controller.signal.aborted) setIsAssessing(false);
    }
  };

  const retryRecording = () => {
    setAssessment(null);
    setAcousticProfile(null);
    setSpeechError(null);
    resetRecording();
  };

  if (isLoadingCard) {
    return (
      <div className="min-h-screen bg-gray-900">
        <SessionHeader activeMode="speaking" title={strings.session.speaking.title} description={strings.session.speaking.subtitle} onModeChange={onModeChange} onExit={onExit} />
        <LoadingState label={strings.session.speaking.loading} className="min-h-[60vh]" />
      </div>
    );
  }

  if (loadError || !card) {
    return (
      <div className="min-h-screen bg-gray-900">
        <SessionHeader activeMode="speaking" title={strings.session.speaking.title} description={strings.session.speaking.subtitle} onModeChange={onModeChange} onExit={onExit} />
        <main className="mx-auto max-w-3xl px-4 py-12">
          <ErrorState title={strings.session.speaking.loadErrorTitle} description={loadError ?? undefined} onRetry={() => void loadCard()} />
        </main>
      </div>
    );
  }

  const clarity = assessment ? clarityCopy[assessment.clarity] : null;
  return (
    <div className="min-h-screen bg-gray-900">
      <SessionHeader
        activeMode="speaking"
        title={strings.session.speaking.title}
        description={strings.session.speaking.subtitle}
        onModeChange={onModeChange}
        onExit={onExit}
      />

      <main
        className="adaptive-frame-medium grid gap-4 py-4 sm:py-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(20rem,0.65fr)]"
        data-testid="speaking-layout"
      >
        <section className="surface-panel overflow-hidden" aria-labelledby="speaking-prompt-title">
          <div className="border-b border-white/[0.07] px-5 py-5 sm:px-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="eyebrow">{strings.session.speaking.eyebrow}</p>
                <h2 id="speaking-prompt-title" className="mt-2 text-2xl font-semibold tracking-[-0.03em] text-white">
                  {strings.session.speaking.promptTitle}
                </h2>
              </div>
              <span className="status-pill">{card.content_context.cefr_level ?? strings.session.speaking.dailyPractice}</span>
            </div>
          </div>

          <div className="px-5 py-6 sm:px-7 sm:py-8">
            <blockquote className="font-display text-3xl leading-snug tracking-[-0.025em] text-white sm:text-4xl min-[1800px]:text-5xl">
              “{expectedText}”
            </blockquote>
            {card.sentence_translation_pt && (
              <p className="mt-3 text-sm leading-6 text-gray-400">{card.sentence_translation_pt}</p>
            )}

            <div className="mt-7 flex flex-wrap gap-2">
              <button type="button" onClick={() => void playReference(1)} disabled={isPlaying || isRecording} className="btn btn-primary min-h-11" data-testid="speaking-play-reference">
                {isPlaying ? strings.session.speaking.playing : strings.session.speaking.listenModel}
              </button>
              <button type="button" onClick={() => void playReference(0.8)} disabled={isPlaying || isRecording} className="btn btn-secondary min-h-11">
                {strings.session.speaking.listenSlow}
              </button>
              <button
                type="button"
                onClick={() => isRecording ? stopRecording() : void startRecording()}
                disabled={isPlaying || isAssessing}
                className={`btn min-h-11 ${isRecording ? 'bg-red-600 text-white hover:bg-red-500' : 'btn-secondary'}`}
                data-testid="speaking-record"
                aria-pressed={isRecording}
              >
                {isRecording ? strings.session.speaking.stopRecording(elapsedSeconds) : strings.session.speaking.record}
              </button>
            </div>

            {(recorderError || speechError) && (
              <p className="mt-4 text-sm text-amber-200" role="alert">{recorderError ?? speechError}</p>
            )}

            {recordingUrl && (
              <div className="mt-6 rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4" data-testid="speaking-recording-ready">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-white">{strings.session.speaking.recordingTitle}</p>
                  <span className="text-xs text-gray-500">{strings.session.speaking.recordingMemory}</span>
                </div>
                <audio controls src={recordingUrl} className="mt-3 w-full" aria-label={strings.session.speaking.recordingAria} />
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" onClick={() => void analyzeRecording()} disabled={isAssessing} className="btn btn-primary min-h-10" data-testid="speaking-assess">
                    {isAssessing ? strings.session.speaking.assessing : localConsent ? strings.session.speaking.assessAgain : strings.session.speaking.assessActivate}
                  </button>
                  <button type="button" onClick={retryRecording} disabled={isAssessing} className="btn btn-secondary min-h-10">{strings.session.speaking.recordAgain}</button>
                </div>
                <p className="mt-3 text-xs leading-5 text-gray-500">
                  {strings.session.speaking.consentNotice}
                </p>
              </div>
            )}

            {assessment && clarity && (
              <div className="mt-6" aria-live="polite" data-testid="speaking-assessment">
                <div className={`rounded-2xl border p-4 ${clarity.className}`}>
                  <h2 className="font-semibold">{clarity.title}</h2>
                  <p className="mt-1 text-sm leading-6 opacity-85">{clarity.body}</p>
                  <p className="mt-2 text-xs opacity-70">{strings.session.speaking.recognizedCount(assessment.matched_words, assessment.expected_words)}</p>
                  {assessment.focus_words.length > 0 && (
                    <p className="mt-2 text-sm font-medium">
                      {strings.session.speaking.focusWords(assessment.focus_words)}
                    </p>
                  )}
                </div>
                <div className="mt-4 rounded-2xl border border-white/[0.08] bg-gray-950/30 p-4">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gray-500">{strings.session.speaking.heardTitle}</p>
                  <p className="mt-2 text-lg text-white">{assessment.transcript || strings.session.speaking.noSpeech}</p>
                  <div className="mt-4 flex flex-wrap gap-2" aria-label={strings.session.speaking.comparisonAria}>
                    {assessment.words.map((word, index) => (
                      <span
                        key={`${word.expected}-${index}`}
                        className={`rounded-lg border px-2.5 py-1.5 text-sm ${word.status === 'matched' ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-100' : 'border-amber-400/25 bg-amber-400/10 text-amber-100'}`}
                        title={word.heard ? strings.session.speaking.recognizedAs(word.heard) : word.status === 'missing' ? strings.session.speaking.notRecognized : undefined}
                      >
                        {word.expected}{word.heard ? <span className="ml-1 text-xs opacity-65">→ {word.heard}</span> : null}
                        <span className="sr-only"> — {word.status === 'matched' ? strings.session.speaking.wordMatched : word.status === 'missing' ? strings.session.speaking.wordMissing : strings.session.speaking.wordDifferent}</span>
                      </span>
                    ))}
                  </div>
                  {assessment.extra_words.length > 0 && (
                    <p className="mt-3 text-xs text-gray-400">
                      {strings.session.speaking.extraWords(assessment.extra_words)}
                    </p>
                  )}
                  <p className="mt-4 text-xs leading-5 text-gray-500">{assessment.limitation}</p>
                </div>
                {acousticProfile && (
                  <section className="mt-4 rounded-2xl border border-white/[0.08] bg-gray-950/30 p-4" aria-labelledby="acoustic-profile-title">
                    <h3 id="acoustic-profile-title" className="text-sm font-semibold text-white">{strings.session.speaking.acousticTitle}</h3>
                    <div className="mt-3 flex flex-wrap gap-2 text-xs text-gray-200">
                      {acousticProfile.paceWordsPerMinute !== null && <span className="status-pill">{strings.session.speaking.pace(acousticProfile.paceWordsPerMinute)}</span>}
                      <span className="status-pill">{strings.session.speaking.voicedTime(acousticProfile.voicedPercentage)}</span>
                      <span className="status-pill">{strings.session.speaking.pauses(acousticProfile.pauseCount, acousticProfile.longestPauseSeconds)}</span>
                      {acousticProfile.pitchSpanSemitones !== null && <span className="status-pill">{strings.session.speaking.pitchSpan(acousticProfile.pitchSpanSemitones)}</span>}
                    </div>
                    <ul className="mt-3 space-y-1 text-sm leading-6 text-gray-300">
                      {acousticProfile.tips.map((tip) => <li key={tip}>• {tip}</li>)}
                    </ul>
                    <p className="mt-3 text-xs leading-5 text-gray-500">{strings.session.speaking.acousticNotice}</p>
                  </section>
                )}
              </div>
            )}
          </div>
        </section>

        <aside className="space-y-4">
          <details className="surface-panel group overflow-hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-sm font-semibold text-white">
              <span>{strings.session.speaking.stepsSummary}</span>
              <span className="flex items-center gap-2 text-xs font-medium text-gray-400">
                {strings.session.speaking.stepsCount}
                <svg viewBox="0 0 20 20" fill="none" className="size-4 transition-transform group-open:rotate-180" aria-hidden="true">
                  <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            </summary>
            <ol className="space-y-4 border-t border-white/[0.07] px-5 py-4 text-sm text-gray-300">
              {strings.session.speaking.steps.map((step, index) => (
                <li key={step.title} className="flex gap-3">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-400/15 text-xs font-bold text-primary-200">{index + 1}</span>
                  <span><strong className="block text-white">{step.title}</strong>{step.body}</span>
                </li>
              ))}
            </ol>
          </details>

          <section className="surface-soft p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-semibold text-white">{strings.session.speaking.transcriptionTitle}</p>
              <span className={`size-2.5 rounded-full ${capabilities?.available ? 'bg-emerald-400' : 'bg-gray-600'}`} aria-hidden="true" />
            </div>
            <p className="mt-2 text-xs leading-5 text-gray-400">
              {capabilities?.available
                ? strings.session.speaking.transcriptionReady
                : strings.session.speaking.transcriptionOff}
            </p>
            {capabilities?.available && (
              <p className="mt-2 text-[11px] leading-5 text-gray-500">
                Clareza de reconhecimento; ainda não mede fonemas, entonação ou sotaque.
              </p>
            )}
          </section>

          {assessment?.adaptive_action === 'retry_same' ? (
            <>
              <button type="button" onClick={retryRecording} disabled={isRecording || isAssessing} className="btn btn-primary min-h-12 w-full" data-testid="speaking-retry-adaptive">
                {strings.session.speaking.retrySame}
              </button>
              <button type="button" onClick={() => void loadCard(card.card_id)} disabled={isRecording || isAssessing} className="btn btn-ghost min-h-11 w-full" data-testid="speaking-next">
                {strings.session.speaking.skipForNow}
              </button>
            </>
          ) : (
            <button type="button" onClick={() => void loadCard(card.card_id)} disabled={isRecording || isAssessing} className="btn btn-secondary min-h-12 w-full" data-testid="speaking-next">
              {assessment?.adaptive_action === 'review_later' ? strings.session.speaking.continueReviewLater : strings.session.speaking.next}
            </button>
          )}
        </aside>
      </main>
    </div>
  );
};

export default SpeakingLabSession;
