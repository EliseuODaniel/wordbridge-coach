/**
 * ScoreBar — qualidade de escrita 0–100 com semântica acessível.
 *
 * Cor nunca é o único canal: barra + número + rótulo textual.
 * Paleta usa os tokens do design system (primary/teal/success).
 */

import React from 'react';

interface ScoreBarProps {
  score: number; // 0-100
  size?: 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  className?: string;
}

const SCORE_THRESHOLDS = {
  excellent: 80,
  good: 60,
  fair: 40,
} as const;

type ScoreTier = 'excellent' | 'good' | 'fair' | 'needsWork';

function getTier(score: number): ScoreTier {
  if (score >= SCORE_THRESHOLDS.excellent) return 'excellent';
  if (score >= SCORE_THRESHOLDS.good) return 'good';
  if (score >= SCORE_THRESHOLDS.fair) return 'fair';
  return 'needsWork';
}

const tierConfig: Record<ScoreTier, { fillClass: string; textClass: string; label: string }> = {
  excellent: { fillClass: 'bg-emerald-500', textClass: 'text-emerald-300', label: 'excelente' },
  good: { fillClass: 'bg-primary-400', textClass: 'text-primary-200', label: 'bom' },
  fair: { fillClass: 'bg-amber-400', textClass: 'text-amber-200', label: 'regular' },
  needsWork: { fillClass: 'bg-red-400', textClass: 'text-red-200', label: 'a melhorar' },
};

const ScoreBar: React.FC<ScoreBarProps> = ({ score, size = 'md', showLabel = true, className = '' }) => {
  const displayedScore = Number.isFinite(score)
    ? Math.max(0, Math.min(100, Math.round(score)))
    : 0;
  const tier = getTier(displayedScore);
  const { fillClass, textClass, label } = tierConfig[tier];

  const sizeClasses = {
    sm: { bar: 'h-1.5', text: 'text-xs' },
    md: { bar: 'h-2.5', text: 'text-sm' },
    lg: { bar: 'h-3.5', text: 'text-sm' },
  };

  const { bar: barSize, text: textSize } = sizeClasses[size];

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <div
        role="progressbar"
        aria-valuenow={displayedScore}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Qualidade da escrita: ${displayedScore} de 100 — ${label}`}
        className={`flex-1 overflow-hidden rounded-full bg-white/[0.08] ${barSize}`}
      >
        <div
          className={`h-full rounded-full transition-all duration-300 ease-out ${fillClass}`}
          style={{ width: `${displayedScore}%` }}
        />
      </div>

      {showLabel && (
        <span className={`${textClass} ${textSize} inline-flex items-center gap-1.5 font-semibold tabular-nums`}>
          <span>{displayedScore}</span>
          <span className="text-xs font-normal opacity-80">/100</span>
          <span className="sr-only">— {label}</span>
          <span aria-hidden="true" className="hidden text-xs font-medium sm:inline">
            · {label}
          </span>
        </span>
      )}
    </div>
  );
};

export default ScoreBar;
