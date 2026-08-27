import { useCallback, useEffect, useRef, useState } from 'react';

import { strings } from '../content/strings';

const MIME_PREFERENCES = [
  'audio/webm;codecs=opus',
  'audio/ogg;codecs=opus',
  'audio/mp4',
  'audio/webm',
];

const preferredMimeType = (): string | undefined => {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return undefined;
  return MIME_PREFERENCES.find((mimeType) => MediaRecorder.isTypeSupported(mimeType));
};

export const useSpeechRecorder = (maxDurationSeconds = 30) => {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordingUrlRef = useRef<string | null>(null);
  const intervalRef = useRef<number | null>(null);
  const stopTimeoutRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [recording, setRecording] = useState<Blob | null>(null);
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const [recorderError, setRecorderError] = useState<string | null>(null);

  const clearTimers = useCallback(() => {
    if (intervalRef.current !== null) window.clearInterval(intervalRef.current);
    if (stopTimeoutRef.current !== null) window.clearTimeout(stopTimeoutRef.current);
    intervalRef.current = null;
    stopTimeoutRef.current = null;
  }, []);

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const resetRecording = useCallback(() => {
    if (recordingUrlRef.current) URL.revokeObjectURL(recordingUrlRef.current);
    recordingUrlRef.current = null;
    setRecordingUrl(null);
    setRecording(null);
    setElapsedSeconds(0);
    setRecorderError(null);
  }, []);

  const stopRecording = useCallback(() => {
    clearTimers();
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }, [clearTimers]);

  const startRecording = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setRecorderError(strings.audio.recorderUnsupported);
      return false;
    }

    resetRecording();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      const mimeType = preferredMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      streamRef.current = stream;
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        clearTimers();
        stopTracks();
        recorderRef.current = null;
        if (!mountedRef.current) return;
        setIsRecording(false);
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (!blob.size) {
          setRecorderError(strings.audio.recorderEmpty);
          return;
        }
        const url = URL.createObjectURL(blob);
        recordingUrlRef.current = url;
        setRecording(blob);
        setRecordingUrl(url);
      };
      recorder.onerror = () => {
        if (mountedRef.current) setRecorderError(strings.audio.recorderInterrupted);
        stopRecording();
      };
      recorder.start(250);
      setIsRecording(true);
      const startedAt = Date.now();
      intervalRef.current = window.setInterval(
        () => setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000)),
        250,
      );
      stopTimeoutRef.current = window.setTimeout(stopRecording, maxDurationSeconds * 1000);
      return true;
    } catch {
      clearTimers();
      stopTracks();
      setRecorderError(strings.audio.microphoneDenied);
      return false;
    }
  }, [clearTimers, maxDurationSeconds, resetRecording, stopRecording, stopTracks]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimers();
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        recorder.stop();
      }
      stopTracks();
      if (recordingUrlRef.current) URL.revokeObjectURL(recordingUrlRef.current);
    };
  }, [clearTimers, stopTracks]);

  return {
    elapsedSeconds,
    isRecording,
    recorderError,
    recording,
    recordingUrl,
    resetRecording,
    startRecording,
    stopRecording,
  };
};
