import { describe, expect, it } from 'vitest';

import { analyzePcm } from './acousticProfile';

const sine = (seconds: number, sampleRate: number, frequency = 180): Float32Array => {
  const samples = new Float32Array(Math.floor(seconds * sampleRate));
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = Math.sin((2 * Math.PI * frequency * index) / sampleRate) * 0.25;
  }
  return samples;
};

describe('analyzePcm', () => {
  it('finds an internal pause and a stable tonal span without claiming pronunciation', () => {
    const sampleRate = 8_000;
    const first = sine(0.8, sampleRate);
    const pause = new Float32Array(Math.floor(0.5 * sampleRate));
    const second = sine(0.8, sampleRate);
    const recording = new Float32Array(first.length + pause.length + second.length);
    recording.set(first);
    recording.set(pause, first.length);
    recording.set(second, first.length + pause.length);

    const profile = analyzePcm(recording, sampleRate, 5);

    expect(profile).not.toBeNull();
    expect(profile?.pauseCount).toBe(1);
    expect(profile?.longestPauseSeconds).toBeGreaterThanOrEqual(0.4);
    expect(profile?.pitchSpanSemitones).toBeLessThan(1);
    expect(profile?.paceWordsPerMinute).toBeGreaterThan(100);
  });

  it('returns an honest no-voice profile for silence', () => {
    const profile = analyzePcm(new Float32Array(8_000), 8_000, 4);

    expect(profile?.voicedPercentage).toBe(0);
    expect(profile?.paceWordsPerMinute).toBeNull();
    expect(profile?.tips[0]).toContain('Não detectei voz');
  });
});
