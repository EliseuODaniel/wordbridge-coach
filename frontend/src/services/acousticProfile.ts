export interface AcousticProfile {
  durationSeconds: number;
  paceWordsPerMinute: number | null;
  voicedPercentage: number;
  pauseCount: number;
  longestPauseSeconds: number;
  pitchSpanSemitones: number | null;
  tips: string[];
}

const percentile = (values: number[], ratio: number): number => {
  if (!values.length) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * ratio))];
};

const rootMeanSquare = (samples: Float32Array, start: number, size: number): number => {
  let sum = 0;
  const end = Math.min(samples.length, start + size);
  for (let index = start; index < end; index += 1) sum += samples[index] ** 2;
  return Math.sqrt(sum / Math.max(end - start, 1));
};

const estimatePitch = (
  samples: Float32Array,
  start: number,
  size: number,
  sampleRate: number,
): number | null => {
  const end = Math.min(samples.length, start + size);
  if (end - start < size * 0.8) return null;
  let mean = 0;
  for (let index = start; index < end; index += 1) mean += samples[index];
  mean /= end - start;

  let energy = 0;
  for (let index = start; index < end; index += 1) energy += (samples[index] - mean) ** 2;
  if (energy < 1e-5) return null;

  const minimumLag = Math.floor(sampleRate / 350);
  const maximumLag = Math.min(Math.floor(sampleRate / 75), end - start - 1);
  let bestLag = 0;
  let bestCorrelation = 0;
  for (let lag = minimumLag; lag <= maximumLag; lag += 1) {
    let numerator = 0;
    let leftEnergy = 0;
    let rightEnergy = 0;
    for (let index = start; index < end - lag; index += 1) {
      const left = samples[index] - mean;
      const right = samples[index + lag] - mean;
      numerator += left * right;
      leftEnergy += left * left;
      rightEnergy += right * right;
    }
    const correlation = numerator / Math.sqrt(Math.max(leftEnergy * rightEnergy, 1e-12));
    if (correlation > bestCorrelation) {
      bestCorrelation = correlation;
      bestLag = lag;
    }
  }
  return bestCorrelation >= 0.55 && bestLag ? sampleRate / bestLag : null;
};

export const analyzePcm = (
  samples: Float32Array,
  sampleRate: number,
  expectedWordCount: number,
): AcousticProfile | null => {
  if (!samples.length || sampleRate <= 0) return null;
  const frameSize = Math.max(Math.floor(sampleRate * 0.03), 64);
  const hopSize = Math.max(Math.floor(frameSize / 2), 32);
  const frameStarts: number[] = [];
  const levels: number[] = [];
  for (let start = 0; start < samples.length; start += hopSize) {
    frameStarts.push(start);
    levels.push(rootMeanSquare(samples, start, frameSize));
  }

  const peakLevel = Math.max(...levels);
  const voiceThreshold = Math.max(0.008, peakLevel * 0.15);
  const voiced = levels.map((level) => level >= voiceThreshold);
  const firstVoiced = voiced.indexOf(true);
  const lastVoiced = voiced.lastIndexOf(true);
  const durationSeconds = samples.length / sampleRate;
  if (firstVoiced < 0 || lastVoiced < 0) {
    return {
      durationSeconds,
      paceWordsPerMinute: null,
      voicedPercentage: 0,
      pauseCount: 0,
      longestPauseSeconds: durationSeconds,
      pitchSpanSemitones: null,
      tips: ['Não detectei voz suficiente para analisar o ritmo.'],
    };
  }

  const hopSeconds = hopSize / sampleRate;
  const speechSpanSeconds = Math.max((lastVoiced - firstVoiced + 1) * hopSeconds, hopSeconds);
  const voicedFrames = voiced.slice(firstVoiced, lastVoiced + 1).filter(Boolean).length;
  const voicedPercentage = Math.round((voicedFrames / (lastVoiced - firstVoiced + 1)) * 100);
  const minimumPauseFrames = Math.ceil(0.25 / hopSeconds);
  let currentPauseFrames = 0;
  let longestPauseFrames = 0;
  let pauseCount = 0;
  for (let index = firstVoiced; index <= lastVoiced; index += 1) {
    if (!voiced[index]) {
      currentPauseFrames += 1;
      continue;
    }
    if (currentPauseFrames >= minimumPauseFrames) pauseCount += 1;
    longestPauseFrames = Math.max(longestPauseFrames, currentPauseFrames);
    currentPauseFrames = 0;
  }
  longestPauseFrames = Math.max(longestPauseFrames, currentPauseFrames);

  const pitchWindow = Math.max(Math.floor(sampleRate * 0.04), 128);
  const pitchValues: number[] = [];
  for (let index = firstVoiced; index <= lastVoiced && pitchValues.length < 80; index += 5) {
    if (!voiced[index]) continue;
    const pitch = estimatePitch(samples, frameStarts[index], pitchWindow, sampleRate);
    if (pitch) pitchValues.push(pitch);
  }
  const lowerPitch = percentile(pitchValues, 0.1);
  const upperPitch = percentile(pitchValues, 0.9);
  const pitchSpanSemitones = lowerPitch > 0 && upperPitch >= lowerPitch
    ? Math.round(12 * Math.log2(upperPitch / lowerPitch) * 10) / 10
    : null;
  const paceWordsPerMinute = expectedWordCount > 0
    ? Math.round((expectedWordCount / speechSpanSeconds) * 60)
    : null;

  const tips: string[] = [];
  if (paceWordsPerMinute !== null && paceWordsPerMinute > 190) {
    tips.push('Tente um pouco mais devagar, preservando o fim de cada palavra.');
  } else if (paceWordsPerMinute !== null && paceWordsPerMinute < 70) {
    tips.push('Tente ligar pequenos blocos de palavras, sem pausar entre cada uma.');
  }
  if (longestPauseFrames * hopSeconds > 1.2) {
    tips.push('Há uma pausa longa; ensaie a frase em dois blocos antes de gravar novamente.');
  }
  if (pitchSpanSemitones !== null && pitchValues.length >= 4 && pitchSpanSemitones < 1.5) {
    tips.push('Experimente destacar a palavra principal com uma leve mudança de entonação.');
  }
  if (!tips.length) tips.push('O ritmo ficou estável; compare agora as palavras marcadas pelo reconhecedor.');

  return {
    durationSeconds: Math.round(durationSeconds * 10) / 10,
    paceWordsPerMinute,
    voicedPercentage,
    pauseCount,
    longestPauseSeconds: Math.round(longestPauseFrames * hopSeconds * 10) / 10,
    pitchSpanSemitones,
    tips,
  };
};

export const analyzeAudioBlob = async (
  recording: Blob,
  expectedWordCount: number,
): Promise<AcousticProfile | null> => {
  const AudioContextClass = window.AudioContext;
  if (!AudioContextClass) return null;
  const context = new AudioContextClass();
  try {
    const decoded = await context.decodeAudioData(await recording.arrayBuffer());
    const samples = new Float32Array(decoded.length);
    for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
      const channelData = decoded.getChannelData(channel);
      for (let index = 0; index < decoded.length; index += 1) {
        samples[index] += channelData[index] / decoded.numberOfChannels;
      }
    }
    return analyzePcm(samples, decoded.sampleRate, expectedWordCount);
  } finally {
    await context.close();
  }
};
