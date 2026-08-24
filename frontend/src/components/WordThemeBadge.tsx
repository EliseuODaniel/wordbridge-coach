/** Temas da palavra — com skeleton para evitar layout shift. */
import React, { useEffect, useState } from 'react';

import { insightsApi } from '../services/apiInsights';
import { withRetry } from '../utils/apiUtils';

interface WordThemeBadgeProps {
  wordId: string;
  className?: string;
}

const WordThemeBadge: React.FC<WordThemeBadgeProps> = ({ wordId, className = '' }) => {
  const [themes, setThemes] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!wordId) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    withRetry(() => insightsApi.getWordThemes(wordId), { maxRetries: 1, baseDelay: 500 })
      .then((data) => { if (!cancelled) setThemes(data); })
      .catch(() => { if (!cancelled) setThemes([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [wordId]);

  if (loading) {
    return (
      <div className={`flex gap-1 ${className}`} aria-busy="true" aria-label="Carregando temas">
        <span className="h-7 w-16 animate-pulse rounded-full bg-white/[0.06]" />
      </div>
    );
  }

  if (themes.length === 0) return null;

  return (
    <div className={`flex flex-wrap gap-1 ${className}`}>
      {themes.map((theme) => (
        <span
          key={theme}
          className="status-pill min-h-7 border-violet-400/20 bg-violet-400/10 px-2.5 py-1 text-xs text-violet-200"
        >
          {theme}
        </span>
      ))}
    </div>
  );
};

export default WordThemeBadge;
