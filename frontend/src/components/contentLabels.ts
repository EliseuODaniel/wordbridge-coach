/**
 * contentLabels — mapeia valores crus do backend para rótulos em PT-BR.
 * Usado em ContentContextBadges e WordThemeBadge.
 */

const DOMAIN_LABELS: Record<string, string> = {
  news: 'notícias',
  literature: 'literatura',
  conversation: 'conversação',
  academic: 'acadêmico',
  business: 'negócios',
  travel: 'viagem',
  general: 'geral',
  everyday: 'cotidiano',
  communication: 'comunicação',
  daily_life: 'dia a dia',
  education: 'educação',
  food: 'alimentação',
  health: 'saúde',
  home: 'casa',
  services: 'serviços',
  shopping: 'compras',
  social: 'vida social',
  technology: 'tecnologia',
  transport: 'transporte',
  weather: 'clima',
  work: 'trabalho',
};

const REGISTER_LABELS: Record<string, string> = {
  formal: 'formal',
  informal: 'informal',
  neutral: 'neutro',
  colloquial: 'coloquial',
};

const QUALITY_STATUS_LABELS: Record<string, string> = {
  approved: 'aprovado',
  validated: 'validado automaticamente',
  literary: 'literário',
  pending: 'pendente',
  rejected: 'rejeitado',
};

export function domainLabel(value: string | null | undefined): string {
  if (!value) return '';
  return DOMAIN_LABELS[value.toLowerCase()] ?? value;
}

export function registerLabel(value: string | null | undefined): string {
  if (!value) return '';
  return REGISTER_LABELS[value.toLowerCase()] ?? value;
}

export function qualityStatusLabel(value: string | null | undefined): string {
  if (!value) return '';
  return QUALITY_STATUS_LABELS[value.toLowerCase()] ?? value;
}

export function languageName(code: string): string {
  const map: Record<string, string> = {
    pt: 'Português',
    en: 'Inglês',
    fr: 'Francês',
    es: 'Espanhol',
  };
  return map[code] ?? code.toUpperCase();
}

export function languageNameShort(code: string): string {
  const map: Record<string, string> = {
    pt: 'PT',
    en: 'EN',
    fr: 'FR',
    es: 'ES',
  };
  return map[code] ?? code.toUpperCase();
}
