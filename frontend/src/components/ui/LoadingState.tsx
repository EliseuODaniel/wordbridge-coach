/**
 * LoadingState / Skeleton — estados de carregamento padronizados.
 *
 * Uso:
 * ```tsx
 * <LoadingState label="Carregando perfis…" />
 * <Skeleton className="h-28 w-full" />
 * <Skeleton lines={3} />
 * ```
 */
import React from 'react';

interface LoadingStateProps {
  label?: string;
  className?: string;
}

export const LoadingState: React.FC<LoadingStateProps> = ({
  label = 'Carregando…',
  className = '',
}) => (
  <div
    role="status"
    aria-live="polite"
    aria-label={label}
    className={`flex flex-col items-center justify-center py-10 text-center ${className}`}
  >
    <div
      className="size-11 animate-spin rounded-full border-2 border-white/10 border-t-primary-400"
      aria-hidden="true"
    />
    <p className="mt-4 text-sm text-gray-400">{label}</p>
    <span className="sr-only">{label}</span>
  </div>
);

interface SkeletonProps {
  className?: string;
  lines?: number;
}

export const Skeleton: React.FC<SkeletonProps> = ({ className = '', lines }) => {
  if (lines && lines > 1) {
    return (
      <div className="space-y-2" aria-hidden="true">
        {Array.from({ length: lines }).map((_, index) => (
          <div
            key={index}
            className={`animate-pulse rounded-xl border border-white/[0.06] bg-white/[0.04] ${index === lines - 1 ? 'w-5/6' : 'w-full'} h-4 ${className}`}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-2xl border border-white/[0.06] bg-white/[0.04] ${className}`}
    />
  );
};

export default LoadingState;
