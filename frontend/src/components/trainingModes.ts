import { strings } from '../content/strings';

export type TrainingMode = 'practice' | 'listening' | 'speaking' | 'chat';

export const normalizeTrainingMode = (value: string | null): TrainingMode | null => {
  if (value === 'practice' || value === 'listening' || value === 'speaking' || value === 'chat') return value;
  if (value === 'spec4' || value === 'lingvist') return 'practice';
  return null;
};

export interface TrainingModeOption {
  id: TrainingMode;
  label: string;
  shortLabel: string;
  summary: string;
  description: string;
  accent: string;
}

export const TRAINING_MODES: TrainingModeOption[] = [
  {
    id: 'practice',
    ...strings.modes.practice,
    accent: 'from-teal-300 to-cyan-500',
  },
  {
    id: 'listening',
    ...strings.modes.listening,
    accent: 'from-amber-300 to-orange-500',
  },
  {
    id: 'speaking',
    ...strings.modes.speaking,
    accent: 'from-sky-400 to-indigo-500',
  },
  {
    id: 'chat',
    ...strings.modes.chat,
    accent: 'from-violet-400 to-fuchsia-500',
  },
];
