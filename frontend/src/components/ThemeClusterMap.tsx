/** Mapa de temas por desempenho — lista honesta, sem artifícios visuais. */
import React, { useEffect, useState } from 'react';

import { insightsApi, type ThemePerformanceResponse } from '../services/apiInsights';
import { getApiErrorCode, getApiErrorMessage, getApiErrorStatus } from '../services/apiErrors';
import { withRetry } from '../utils/apiUtils';
import { Skeleton } from './ui/LoadingState';
import InfoTooltip from './InfoTooltip';

interface ThemeClusterMapProps {
  userId: string;
  refreshTrigger?: number;
  className?: string;
}

const normalizedRatio = (value: number): number => (
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
);

const ThemeClusterMap: React.FC<ThemeClusterMapProps> = ({ userId, refreshTrigger, className = '' }) => {
  const [themes, setThemes] = useState<ThemePerformanceResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const fetchThemes = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await withRetry(() => insightsApi.getUserThemes(userId), {
          maxRetries: 2,
          baseDelay: 1000,
        });
        if (!cancelled) setThemes(data);
      } catch (err) {
        if (cancelled) return;
        const status = getApiErrorStatus(err);
        const code = getApiErrorCode(err);
        const message = getApiErrorMessage(err, 'Erro desconhecido');
        if (status === 404) setError('Ainda não há dados de temas.');
        else if (typeof status === 'number' && status >= 500) setError('Servidor temporariamente indisponível. Tente novamente.');
        else if (code === 'NETWORK_ERROR' || message.includes('Network Error')) setError('Erro de rede — verifique a conexão.');
        else setError(message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchThemes();
    return () => { cancelled = true; };
  }, [userId, refreshTrigger, retryKey]);

  if (loading) {
    return (
      <div className={`surface-soft p-4 ${className}`} aria-busy="true" aria-label="Carregando temas">
        <div className="mb-3 h-4 w-3/4 animate-pulse rounded bg-white/[0.06]" />
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={`surface-soft p-4 ${className}`} role="alert" data-testid="theme-performance">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-gray-200">Desempenho por tema</h3>
          <InfoTooltip label="Sobre este painel">Cada tema mostra sua precisão média nas últimas sessões.</InfoTooltip>
        </div>
        <p className="text-sm text-red-200">{error}</p>
        <button type="button" onClick={() => setRetryKey((k) => k + 1)} className="btn btn-secondary mt-3 min-h-9 text-xs">
          Tentar novamente
        </button>
      </div>
    );
  }

  if (themes.length === 0) {
    return (
      <div className={`surface-soft p-4 ${className}`} data-testid="theme-performance">
        <h3 className="text-sm font-semibold text-gray-200">Desempenho por tema</h3>
        <p className="mt-2 text-sm leading-6 text-gray-400">Ainda não há dados de temas. Continue praticando para ver seu desempenho por tema aqui.</p>
      </div>
    );
  }

  const sortedThemes = [...themes].sort((a, b) => normalizedRatio(a.accuracy) - normalizedRatio(b.accuracy));

  // Fill color (solid) + track is always bg-white/[0.07]
  const getFillColor = (accuracy: number) => {
    if (accuracy >= 0.8) return 'bg-emerald-500';
    if (accuracy >= 0.6) return 'bg-amber-400';
    if (accuracy >= 0.4) return 'bg-orange-500';
    return 'bg-red-500';
  };

  const getDotColor = (accuracy: number) => {
    if (accuracy >= 0.8) return 'bg-emerald-500';
    if (accuracy >= 0.6) return 'bg-amber-400';
    if (accuracy >= 0.4) return 'bg-orange-500';
    return 'bg-red-500';
  };

  // Text alternatives for screen readers
  const summary = sortedThemes.map((t) => `${t.name}: ${(normalizedRatio(t.accuracy) * 100).toFixed(0)}% (${t.attempts} tentativas)`).join('; ');

  return (
    <div className={`surface-soft p-4 ${className}`} data-testid="theme-performance">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-200">Desempenho por tema</h3>
        <InfoTooltip label="Sobre este painel">Ordenado do tema com menor precisão para o maior.</InfoTooltip>
      </div>

      <div
        role="img"
        aria-label={`Desempenho por tema: ${summary}`}
        className="space-y-2.5"
      >
        {sortedThemes.map((theme) => (
          <div key={theme.theme_id} className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-gray-200">{theme.name}</div>
              <div className="text-xs text-gray-400">
                {theme.attempts} tentativas · {(Math.max(0, Number.isFinite(theme.avg_response_time_ms) ? theme.avg_response_time_ms : 0) / 1000).toFixed(1)}s em média
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <span className="min-w-9 text-right text-sm font-semibold tabular-nums text-gray-200">
                {(normalizedRatio(theme.accuracy) * 100).toFixed(0)}%
              </span>
              <div className="h-2 w-16 overflow-hidden rounded-full bg-white/[0.07]" aria-hidden="true">
                <div
                  className={`h-full rounded-full transition-all ${getFillColor(normalizedRatio(theme.accuracy))}`}
                  style={{ width: `${Math.round(normalizedRatio(theme.accuracy) * 100)}%` }}
                />
              </div>
              <span className={`size-2 shrink-0 rounded-full ${getDotColor(normalizedRatio(theme.accuracy))}`} aria-hidden="true" />
            </div>
          </div>
        ))}
      </div>

      <details className="mt-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2">
        <summary className="cursor-pointer text-xs font-medium text-gray-300">Ver dados em tabela</summary>
        <table className="mt-2 w-full text-left text-xs">
          <thead>
            <tr className="text-gray-500">
              <th className="py-1 font-medium">Tema</th>
              <th className="py-1 text-right font-medium">Precisão</th>
              <th className="py-1 text-right font-medium">Tentativas</th>
            </tr>
          </thead>
          <tbody>
            {sortedThemes.map((theme) => (
              <tr key={`row-${theme.theme_id}`} className="border-t border-white/[0.06]">
                <td className="py-1.5 text-gray-200">{theme.name}</td>
                <td className="py-1.5 text-right tabular-nums text-gray-300">{(normalizedRatio(theme.accuracy) * 100).toFixed(0)}%</td>
                <td className="py-1.5 text-right tabular-nums text-gray-400">{theme.attempts}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>

      <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-white/[0.07] pt-3 text-xs text-gray-500">
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-red-500" aria-hidden="true" /> &lt;40%</span>
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-orange-500" aria-hidden="true" /> 40–59%</span>
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-amber-400" aria-hidden="true" /> 60–79%</span>
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-emerald-500" aria-hidden="true" /> ≥80%</span>
      </div>
    </div>
  );
};

export default ThemeClusterMap;
