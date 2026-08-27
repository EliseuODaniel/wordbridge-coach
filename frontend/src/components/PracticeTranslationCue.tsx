import React from 'react';

import { strings } from '../content/strings';

interface PracticeTranslationCueProps {
  wordTranslation: string | null;
  sentenceTranslation: string | null;
  expanded: boolean;
  showSentenceTranslation: boolean;
  onToggle: () => void;
}

const PracticeTranslationCue: React.FC<PracticeTranslationCueProps> = ({
  wordTranslation,
  sentenceTranslation,
  expanded,
  showSentenceTranslation,
  onToggle,
}) => {
  const detailsId = 'practice-translation-details';
  const word = wordTranslation?.trim() || strings.session.practice.translationsUnavailable;
  const sentence = sentenceTranslation?.trim() || strings.session.practice.translationsUnavailable;

  return (
    <section
      className="mt-6 overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.025]"
      aria-label={strings.session.practice.translationsLabel}
      data-testid="practice-translation-cue"
    >
      <button
        type="button"
        onClick={onToggle}
        className="flex min-h-14 w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-white/[0.035] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-400"
        aria-expanded={expanded}
        aria-controls={expanded && showSentenceTranslation ? detailsId : undefined}
      >
        <span className="min-w-0">
          <span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-gray-500">
            {strings.session.practice.wordTranslation}
          </span>
          <strong className="mt-0.5 block truncate text-sm font-semibold text-gray-100" data-testid="practice-word-translation">
            {expanded ? word : strings.session.practice.showTranslations}
          </strong>
        </span>
        <svg
          viewBox="0 0 20 20"
          fill="none"
          className={`size-5 shrink-0 text-gray-400 transition-transform ${expanded ? 'rotate-180' : ''}`}
          aria-hidden="true"
        >
          <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="sr-only">
          {expanded ? strings.session.practice.hideTranslations : strings.session.practice.showTranslations}
        </span>
      </button>

      {expanded && showSentenceTranslation && (
        <div id={detailsId} className="border-t border-white/[0.07] px-4 py-3" data-testid="practice-translation-details">
          <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-gray-500">
            {strings.session.practice.sentenceTranslation}
          </div>
          <p className="mt-1 text-sm leading-6 text-gray-300" data-testid="practice-sentence-translation">
            {sentence}
          </p>
        </div>
      )}
    </section>
  );
};

export default PracticeTranslationCue;
