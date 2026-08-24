/** Audio service for TTS playback */

import { buildTtsUrl, resolveBrowserUrl } from './transportUrls';

export class AudioService {
  private audioCache = new Map<string, HTMLAudioElement>();
  private blobUrlCache = new Map<string, string>();
  private currentAudio: HTMLAudioElement | null = null;
  private currentPlaybackCancel: (() => void) | null = null;

  getAudioUrl(text: string, language: string, audioType: 'word' | 'sentence'): string {
    const slug = this.generateSlug(text);
    return buildTtsUrl(`/api/audio/${language}/${audioType}/${slug}.wav`);
  }

  async generateAudio(
    text: string,
    language: string,
    audioType: 'word' | 'sentence'
  ): Promise<string> {
    const cacheKey = `${language}-${audioType}-${text}`;
    if (this.audioCache.has(cacheKey)) {
      return cacheKey;
    }

    const endpoint = audioType === 'word' ? 'word' : 'sentence';
    const id = this.generateSlug(text);
    const url = buildTtsUrl(`/api/tts/${endpoint}/${id}?text=${encodeURIComponent(text)}&lang=${language}`);

    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`TTS generation failed: ${response.status} ${response.statusText}`);
    }

    const blob = await response.blob();
    const audioUrl = URL.createObjectURL(blob);
    this.revokeBlobUrl(cacheKey);

    const audio = new Audio(audioUrl);
    this.attachLifecycleListeners(audio);
    this.audioCache.set(cacheKey, audio);
    this.blobUrlCache.set(cacheKey, audioUrl);

    return cacheKey;
  }

  async playAudio(cacheKey: string): Promise<void> {
    this.stopCurrentAudio();

    const audio = this.audioCache.get(cacheKey);
    if (!audio) {
      throw new Error(`Audio not found in cache: ${cacheKey}`);
    }

    this.currentAudio = audio;
    audio.currentTime = 0;
    this.attachLifecycleListeners(audio);
    await audio.play();
  }

  async playWordAudio(word: string, language = 'en'): Promise<void> {
    const cacheKey = await this.generateAudio(word, language, 'word');
    await this.playAudio(cacheKey);
  }

  async playSentenceAudio(sentence: string, language = 'en'): Promise<void> {
    const cacheKey = await this.generateAudio(sentence, language, 'sentence');
    await this.playAudio(cacheKey);
  }

  stopCurrentAudio(): void {
    const cancelPendingPlayback = this.currentPlaybackCancel;
    this.currentPlaybackCancel = null;
    cancelPendingPlayback?.();

    if (!this.currentAudio) {
      return;
    }

    this.currentAudio.pause();
    this.currentAudio.currentTime = 0;
    this.currentAudio = null;
  }

  private generateSlug(text: string): string {
    let hash = 0;
    for (let i = 0; i < text.length; i++) {
      const char = text.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return Math.abs(hash).toString(16).substring(0, 12);
  }

  private attachLifecycleListeners(audio: HTMLAudioElement): void {
    audio.onended = () => {
      if (this.currentAudio === audio) {
        this.currentAudio = null;
      }
    };

    audio.onerror = () => {
      if (this.currentAudio === audio) {
        this.currentAudio = null;
      }
    };
  }

  private revokeBlobUrl(cacheKey: string): void {
    const existingBlobUrl = this.blobUrlCache.get(cacheKey);
    if (existingBlobUrl) {
      URL.revokeObjectURL(existingBlobUrl);
      this.blobUrlCache.delete(cacheKey);
    }
  }

  async preloadFromUrl(url: string): Promise<void> {
    try {
      if (this.audioCache.has(url)) {
        return;
      }

      const resolved = resolveBrowserUrl(url);
      const audio = new Audio(resolved);
      audio.preload = 'auto';
      this.attachLifecycleListeners(audio);
      this.audioCache.set(url, audio);
      audio.load();
      audio.addEventListener('canplaythrough', () => {}, { once: true });
    } catch {
      // Preload é best-effort; falha silenciosa.
    }
  }

  async playFromUrl(url: string): Promise<void> {
    try {
      if (this.audioCache.has(url)) {
        const cachedAudio = this.audioCache.get(url)!;
        this.stopCurrentAudio();
        this.currentAudio = cachedAudio;
        cachedAudio.currentTime = 0;
        this.attachLifecycleListeners(cachedAudio);
        await cachedAudio.play();
        return;
      }

      this.stopCurrentAudio();

      const resolved = resolveBrowserUrl(url);
      const audio = new Audio(resolved);
      this.attachLifecycleListeners(audio);
      this.currentAudio = audio;

      audio.addEventListener('canplaythrough', () => {
        this.audioCache.set(url, audio);
      }, { once: true });

      await audio.play();
      this.audioCache.set(url, audio);
    } catch (error) {
      this.currentAudio = null;
      throw error;
    }
  }

  clearCache(): void {
    this.stopCurrentAudio();
    for (const cacheKey of this.blobUrlCache.keys()) {
      this.revokeBlobUrl(cacheKey);
    }
    this.audioCache.clear();
  }

  async playFromUrlAndWaitEnded(
    url: string,
    timeoutMs: number = 60000,
    signal?: AbortSignal
  ): Promise<void> {
    if (signal?.aborted) {
      return;
    }

    this.stopCurrentAudio();

    const cachedAudio = this.audioCache.get(url);
    const audio = cachedAudio ?? new Audio(resolveBrowserUrl(url));
    audio.currentTime = 0;
    this.attachLifecycleListeners(audio);
    this.currentAudio = audio;

    return new Promise((resolve, reject) => {
      let timeoutHandle: number | null = null;
      let hasResolved = false;

      const cleanup = () => {
        if (timeoutHandle) {
          clearTimeout(timeoutHandle);
          timeoutHandle = null;
        }
        audio.removeEventListener('ended', handleEnded);
        audio.removeEventListener('error', handleError);
        signal?.removeEventListener('abort', handleAbort);
        if (this.currentPlaybackCancel === cancelPlayback) {
          this.currentPlaybackCancel = null;
        }
      };

      const finishOnce = (error?: Error) => {
        if (!hasResolved) {
          hasResolved = true;
          cleanup();
          if (error) reject(error);
          else resolve();
        }
      };

      const handleEnded = () => finishOnce();
      const handleError = () => finishOnce(new Error('Audio playback failed'));

      const cancelPlayback = () => {
        finishOnce();
      };

      const handleAbort = () => {
        if (this.currentAudio === audio) {
          audio.pause();
          audio.currentTime = 0;
          this.currentAudio = null;
        }
        finishOnce();
      };

      this.currentPlaybackCancel = cancelPlayback;
      audio.addEventListener('ended', handleEnded, { once: true });
      audio.addEventListener('error', handleError, { once: true });
      signal?.addEventListener('abort', handleAbort, { once: true });

      timeoutHandle = window.setTimeout(() => {
        if (this.currentAudio === audio) {
          audio.pause();
          audio.currentTime = 0;
          this.currentAudio = null;
        }
        finishOnce(new Error('Audio playback timed out'));
      }, timeoutMs);

      audio.play()
        .then(() => {
          this.audioCache.set(url, audio);
        })
        .catch(handleError);
    });
  }
}

export const audioService = new AudioService();
