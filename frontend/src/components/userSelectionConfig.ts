import { statsService } from '../services/stats';
import type { CourseGoalCapability, CourseLanguageCapability } from '../services/apiCourseCapabilities';
import type { ProfileStats } from './ProfileCard';

export interface TargetLanguageOption {
  code: string;
  name: string;
  flag: string;
}

export interface VocabularyGoalOption extends CourseGoalCapability {
  label: string;
  description: string;
}

const TARGET_LANGUAGE_LABELS: Record<string, Omit<TargetLanguageOption, 'code'>> = {
  en: { name: 'Inglês', flag: 'EN' },
  fr: { name: 'Francês', flag: 'FR' },
};

export const NATIVE_LANGUAGES = [
  { code: 'pt', name: 'Português', flag: 'PT' },
  { code: 'es', name: 'Espanhol', flag: 'ES' },
  { code: 'fr', name: 'Francês', flag: 'FR' },
  { code: 'en', name: 'Inglês', flag: 'EN' },
];

export function buildTargetLanguageOptions(
  capabilities: CourseLanguageCapability[]
): TargetLanguageOption[] {
  return capabilities
    .filter((capability) => capability.course_available)
    .map((capability) => ({
      code: capability.code,
      name: TARGET_LANGUAGE_LABELS[capability.code]?.name ?? capability.name,
      flag: TARGET_LANGUAGE_LABELS[capability.code]?.flag ?? capability.code.toUpperCase(),
    }));
}

export function buildVocabularyGoalOptions(
  capability: CourseLanguageCapability | undefined
): VocabularyGoalOption[] {
  return (capability?.goals ?? []).map((goal) => ({
    ...goal,
    label: new Intl.NumberFormat('pt-BR').format(goal.rank),
    description: goal.content_status === 'ready'
      ? `${goal.deliverable_word_count} palavras com exercícios locais nesta faixa.`
      : `Meta de expansão por frequência; ${goal.deliverable_word_count} palavras têm exercícios locais hoje.`,
  }));
}

export function buildProfileStats(
  stats: Awaited<ReturnType<typeof statsService.getBasicStats>>
): ProfileStats {
  return {
    mastered_words: stats.mature_count,
    accuracy: Math.round(stats.accuracy_today * 100),
  };
}
