/** Progresso ao longo do tempo — séries separadas com escala real. */
import React, { useEffect, useState } from 'react';

import { insightsApi, type DailyStatsResponse } from '../services/apiInsights';
import { getApiErrorCode, getApiErrorStatus } from '../services/apiErrors';
import { withRetry } from '../utils/apiUtils';
import InfoTooltip from './InfoTooltip';

interface ProgressOverTimeChartProps {
  userId: string;
  refreshTrigger?: number;
  className?: string;
}

function formatDateLabel(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  } catch {
    return iso.slice(0, 10);
  }
}

function clampRatio(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

const ProgressOverTimeChart: React.FC<ProgressOverTimeChartProps> = ({ userId, refreshTrigger, className = '' }) => {
  const [data, setData] = useState<DailyStatsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const fetchDailyStats = async () => {
      setLoading(true);
      setError(null);
      try {
        const d = await withRetry(() => insightsApi.getUserDailyStats(userId, 30), { maxRetries: 2, baseDelay: 1000 });
        if (!cancelled) setData(d);
      } catch (err) {
        if (cancelled) return;
        const status = getApiErrorStatus(err);
        const code = getApiErrorCode(err);
        if (status === 404) setError('Ainda não há dados de progresso.');
        else if (typeof status === 'number' && status >= 500) setError('Servidor temporariamente indisponível. Tente novamente.');
        else if (code === 'NETWORK_ERROR') setError('Erro de rede — verifique a conexão.');
        else setError('Não foi possível carregar o progresso.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchDailyStats();
    return () => { cancelled = true; };
  }, [userId, refreshTrigger, retryKey]);

  if (loading) {
    return (
      <div className={`surface-soft p-4 ${className}`} aria-busy="true" aria-label="Carregando progresso">
        <div className="animate-pulse">
          <div className="mb-3 h-4 w-3/4 rounded bg-white/[0.06]" />
          <div className="mb-3 h-32 rounded bg-white/[0.06]" />
          <div className="h-3 w-1/2 rounded bg-white/[0.06]" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className={`surface-soft p-4 ${className}`} role="alert" data-testid="progress-chart">
        <h3 className="mb-2 text-sm font-semibold text-gray-200">Progresso ao longo do tempo</h3>
        <p className="text-sm text-gray-400">{error || 'Sem dados de progresso.'}</p>
        {error && (
          <button type="button" onClick={() => setRetryKey((k) => k + 1)} className="btn btn-secondary mt-3 min-h-9 text-xs">
            Tentar novamente
          </button>
        )}
      </div>
    );
  }

  const { daily_stats, summary } = data;

  if (daily_stats.length === 0) {
    return (
      <div className={`surface-soft p-4 ${className}`} data-testid="progress-chart">
        <h3 className="mb-2 text-sm font-semibold text-gray-200">Progresso ao longo do tempo</h3>
        <p className="text-sm leading-6 text-gray-400">Ainda não há dados diários. Continue estudando para ver sua evolução aqui.</p>
      </div>
    );
  }

  // Single-day: avoid division by zero
  const isSingleDay = daily_stats.length === 1;
  const maxMasteredWordsRaw = Math.max(0, ...daily_stats.map((d) => Math.max(0, d.cumulative_mastered_words)));
  const maxMasteredWords = Math.max(1, maxMasteredWordsRaw);
  const plotLeft = 42;
  const plotRight = 252;
  const plotWidth = plotRight - plotLeft;

  const xFor = (index: number) => {
    if (isSingleDay) return plotLeft + plotWidth / 2;
    return plotLeft + (index / (daily_stats.length - 1)) * plotWidth;
  };

  const yVocab = (v: number) => 110 - (Math.min(maxMasteredWords, Math.max(0, v)) / maxMasteredWords) * 80;
  const yAcc = (acc: number) => 110 - clampRatio(acc) * 80;
  const vocabularyTicks = maxMasteredWordsRaw > 0
    ? [0, maxMasteredWordsRaw / 2, maxMasteredWordsRaw]
    : [0];

  const vocabularyPath = daily_stats.map((s, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i)},${yVocab(s.cumulative_mastered_words)}`).join(' ');
  const accuracyPath = daily_stats.map((s, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i)},${yAcc(s.accuracy)}`).join(' ');

  const averageAccuracy = clampRatio(summary.avg_accuracy);
  const summaryText = `${summary.vocabulary_growth} palavras, precisão média ${(averageAccuracy * 100).toFixed(1)}%, ${summary.total_days} dias ativos`;

  return (
    <div className={`surface-soft p-4 ${className}`} data-testid="progress-chart">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-200">Progresso ao longo do tempo</h3>
        <InfoTooltip label="Sobre este gráfico">Vocabulário acumulado (linha contínua) e precisão diária (tracejada). Cada eixo tem sua escala.</InfoTooltip>
      </div>

      <div
        className="mb-3"
        role="img"
        aria-label={`Gráfico de progresso: ${summaryText}`}
      >
        <svg width="100%" height="148" viewBox="0 0 300 148" aria-hidden="true">
          {[0, 25, 50, 75, 100].map((pct) => (
            <line key={pct} x1={plotLeft} y1={110 - pct * 0.8} x2={plotRight} y2={110 - pct * 0.8} stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
          ))}

          <path d={vocabularyPath} fill="none" stroke="#2dd4bf" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          <path d={accuracyPath} fill="none" stroke="#6677f5" strokeWidth="2" strokeDasharray="4,3" strokeLinejoin="round" strokeLinecap="round" />

          {daily_stats.map((stat, i) => (
            <circle key={i} cx={xFor(i)} cy={yVocab(stat.cumulative_mastered_words)} r="2.5" fill="#2dd4bf" />
          ))}
          {daily_stats.map((stat, i) => (
            <circle key={`acc-${i}`} cx={xFor(i)} cy={yAcc(stat.accuracy)} r="2.5" fill="#6677f5" />
          ))}

          {/* Eixo esquerdo: vocabulário na escala observada */}
          {vocabularyTicks.map((value) => (
            <text key={`vocab-${value}`} x={plotLeft - 6} y={yVocab(value) + 4} textAnchor="end" fill="#2dd4bf" fontSize="9">
              {Math.round(value)}
            </text>
          ))}
          <text x="4" y="20" fill="#2dd4bf" fontSize="8" textAnchor="start">palavras</text>

          {/* Eixo direito: precisão fixa em 0–100% */}
          {[0, 50, 100].map((pct) => (
            <text key={`accuracy-${pct}`} x={plotRight + 6} y={110 - pct * 0.8 + 4} textAnchor="start" fill="#818cf8" fontSize="9">
              {pct}%
            </text>
          ))}
          <text x="257" y="20" fill="#818cf8" fontSize="8" textAnchor="start">%</text>

          {/* X labels: first, middle, last */}
          {daily_stats.length > 1 ? (
            <>
              <text x={xFor(0)} y="128" textAnchor="middle" fill="#66758c" fontSize="9">{formatDateLabel(daily_stats[0].date)}</text>
              {daily_stats.length > 2 && (
                <text x={xFor(Math.floor(daily_stats.length / 2))} y="128" textAnchor="middle" fill="#66758c" fontSize="9">
                  {formatDateLabel(daily_stats[Math.floor(daily_stats.length / 2)].date)}
                </text>
              )}
              <text x={xFor(daily_stats.length - 1)} y="128" textAnchor="middle" fill="#66758c" fontSize="9">
                {formatDateLabel(daily_stats[daily_stats.length - 1].date)}
              </text>
            </>
          ) : (
            <text x={xFor(0)} y="128" textAnchor="middle" fill="#66758c" fontSize="9">{formatDateLabel(daily_stats[0].date)}</text>
          )}
        </svg>
      </div>

      <div className="mb-3 flex items-center justify-center gap-4 text-xs text-gray-400">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-teal-400" aria-hidden="true" /> Vocabulário (acumulado)</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 border-t-2 border-dashed border-primary-400" aria-hidden="true" /> Precisão (%)</span>
      </div>

      <details className="mb-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2">
        <summary className="cursor-pointer text-xs font-medium text-gray-300">Ver dados em tabela</summary>
        <table className="mt-2 w-full text-left text-xs">
          <thead>
            <tr className="text-gray-500">
              <th className="py-1 font-medium">Data</th>
              <th className="py-1 text-right font-medium">Acumulado</th>
              <th className="py-1 text-right font-medium">Precisão</th>
            </tr>
          </thead>
          <tbody>
            {daily_stats.map((s) => (
              <tr key={s.date} className="border-t border-white/[0.06]">
                <td className="py-1.5 text-gray-300">{formatDateLabel(s.date)}</td>
                <td className="py-1.5 text-right tabular-nums text-gray-200">{s.cumulative_mastered_words}</td>
                <td className="py-1.5 text-right tabular-nums text-gray-300">{(clampRatio(s.accuracy) * 100).toFixed(0)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>

      <div className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <div className="text-xs text-gray-400">Vocabulário total</div>
          <div className="text-lg font-semibold tabular-nums text-white">{summary.vocabulary_growth.toLocaleString('pt-BR')} palavras</div>
        </div>
        <div>
          <div className="text-xs text-gray-400">Precisão média</div>
          <div className="text-lg font-semibold tabular-nums text-white">{(averageAccuracy * 100).toFixed(1)}%</div>
        </div>
        <div>
          <div className="text-xs text-gray-400">Média diária</div>
          <div className="text-lg font-semibold tabular-nums text-white">{summary.avg_daily_cards.toFixed(1)} cards</div>
        </div>
        <div>
          <div className="text-xs text-gray-400">Dias ativos</div>
          <div className="text-lg font-semibold tabular-nums text-white">{summary.total_days}</div>
        </div>
      </div>
    </div>
  );
};

export default ProgressOverTimeChart;
