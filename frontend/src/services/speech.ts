import { api } from './api';

export interface SpeakResult {
  engine: 'server' | 'browser' | 'silent';
}

let activeAudio: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;

export const stopSpeechPlayback = (): void => {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.src = '';
    activeAudio = null;
  }
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
};

const speakWithBrowser = (text: string, rate: number): Promise<SpeakResult> =>
  new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve({ engine: 'silent' });
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-US';
      utterance.rate = Math.min(Math.max(rate, 0.5), 1.5);
      utterance.onend = () => resolve({ engine: 'browser' });
      utterance.onerror = () => resolve({ engine: 'browser' });
      window.speechSynthesis.speak(utterance);
    } catch {
      resolve({ engine: 'silent' });
    }
  });

export const speakText = async (
  text: string,
  options: { rate?: number; voice?: string; signal?: AbortSignal } = {},
): Promise<SpeakResult> => {
  const rate = options.rate ?? 1.0;
  stopSpeechPlayback();

  try {
    const blob = await api.fetchTtsAudio(text, {
      rate,
      voice: options.voice,
      signal: options.signal,
    });
    const url = URL.createObjectURL(blob);
    activeObjectUrl = url;
    const audio = new Audio(url);
    audio.playbackRate = rate;
    activeAudio = audio;

    await new Promise<void>((resolve, reject) => {
      audio.onended = () => resolve();
      audio.onerror = () => reject(new Error('audio_playback_error'));
      const playPromise = audio.play();
      if (playPromise) {
        playPromise.catch(reject);
      }
    });

    if (activeObjectUrl === url) {
      URL.revokeObjectURL(url);
      activeObjectUrl = null;
    }
    if (activeAudio === audio) {
      activeAudio = null;
    }
    return { engine: 'server' };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { engine: 'silent' };
    }
    stopSpeechPlayback();
    return speakWithBrowser(text, rate);
  }
};
