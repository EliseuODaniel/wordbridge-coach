export type TrainingMode = 'practice' | 'chat';

export const normalizeTrainingMode = (value: string | null): TrainingMode | null => {
  if (value === 'practice' || value === 'chat') return value;
  if (value === 'spec4' || value === 'lingvist') return 'practice';
  return null;
};

export interface TrainingModeOption {
  id: TrainingMode;
  label: string;
  shortLabel: string;
  description: string;
  accent: string;
}

export const TRAINING_MODES: TrainingModeOption[] = [
  {
    id: 'practice',
    label: 'Prática contextual',
    shortLabel: 'Prática',
    description: 'Recupere palavras no contexto com repetição espaçada e ajuda adaptativa.',
    accent: 'from-teal-300 to-cyan-500',
  },
  {
    id: 'chat',
    label: 'Chat Coach',
    shortLabel: 'Conversa',
    description: 'Pratique produção livre com orientação em tempo real.',
    accent: 'from-violet-400 to-fuchsia-500',
  },
];
