import { useEffect, useRef, useState } from 'react';

import { speechApi } from '../services/apiSpeech';
import { strings } from '../content/strings';
import { useSpeechRecorder } from './useSpeechRecorder';

interface VoiceDictationButtonProps {
  disabled?: boolean;
  onTranscript: (transcript: string) => void;
}

const VoiceDictationButton = ({ disabled = false, onTranscript }: VoiceDictationButtonProps) => {
  const {
    elapsedSeconds,
    isRecording,
    recorderError,
    recording,
    resetRecording,
    startRecording,
    stopRecording,
  } = useSpeechRecorder(30);
  const [status, setStatus] = useState<string | null>(null);
  const [isPreparing, setIsPreparing] = useState(false);
  const processedRecordingRef = useRef<Blob | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const transcriptHandlerRef = useRef(onTranscript);
  transcriptHandlerRef.current = onTranscript;

  useEffect(() => {
    if (!recording || processedRecordingRef.current === recording) return;
    processedRecordingRef.current = recording;
    const controller = new AbortController();
    requestRef.current?.abort();
    requestRef.current = controller;
    setStatus(strings.session.chat.voice.transcribing);
    speechApi.transcribe(recording, 'auto', controller.signal)
      .then((result) => {
        if (!result.transcript.trim()) {
          setStatus(strings.session.chat.voice.noSpeech);
          return;
        }
        transcriptHandlerRef.current(result.transcript.trim());
        setStatus(strings.session.chat.voice.added);
        resetRecording();
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setStatus(error instanceof Error ? error.message : strings.session.chat.voice.failed);
      });
    return () => controller.abort();
  }, [recording, resetRecording]);

  useEffect(() => () => requestRef.current?.abort(), []);

  const handleClick = async () => {
    if (isRecording) {
      stopRecording();
      return;
    }
    setStatus(null);
    setIsPreparing(true);
    try {
      const capabilities = await speechApi.capabilities();
      if (!capabilities.available) {
        setStatus(strings.session.chat.voice.unavailable);
        return;
      }
      await startRecording();
    } catch {
      setStatus(strings.session.chat.voice.checkFailed);
    } finally {
      setIsPreparing(false);
    }
  };

  const message = recorderError ?? status;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <button
        type="button"
        onClick={handleClick}
        disabled={disabled || isPreparing}
        className={`icon-button min-h-9 min-w-9 ${isRecording ? 'border-red-400/40 bg-red-500/15 text-red-200' : ''}`}
        aria-label={isRecording
          ? strings.session.chat.voice.stopAria(elapsedSeconds)
          : strings.session.chat.voice.startAria}
        title={strings.session.chat.voice.title}
        data-testid="chat-voice-dictation"
      >
        {isRecording ? (
          <span className="size-2.5 animate-pulse rounded-sm bg-current" aria-hidden="true" />
        ) : (
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <rect x="8" y="3" width="8" height="12" rx="4" />
            <path strokeLinecap="round" d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" />
          </svg>
        )}
      </button>
      {isRecording && <span className="shrink-0 text-xs text-red-200">{elapsedSeconds}s</span>}
      {message && (
        <span className="min-w-0 truncate text-xs text-gray-400" role="status" aria-live="polite">
          {message}
        </span>
      )}
    </div>
  );
};

export default VoiceDictationButton;
