export const isTranslationAvailable = (translation: string | null | undefined): boolean => {
  return translation != null && typeof translation === 'string' && translation.trim().length > 0;
};
