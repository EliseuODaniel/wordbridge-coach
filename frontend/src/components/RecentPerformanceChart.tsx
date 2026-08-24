/** Desempenho recente — sparkline com escala fixa 0–100%. */
import React, { useEffect, useState } from 'react';

import { insightsApi, type RecentPerformanceResponse } from '../services/apiInsights';
import { getApiErrorCode, getApiErrorStatus } from '../services/apiErrors';
import { withRetry } from '../utils/apiUtils';
import InfoTooltip from './InfoTooltip';

interface RecentPerformanceChartProps {
  userId: string;
  className?: string;
  refreshTrigger?: number;
}

const RecentPerformanceChart: React.FC<RecentPerformanceChartProps> = ({ userId, className = '', refreshTrigger }) => {
  const [data, setData] = useState<RecentPerformanceResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const fetchPerformance = async () => {
      setLoading(true);
      setError(null);
      try {
        const d = await withRetry(() => insightsApi.getRecentPerformance(userId), { maxRetries: 2, baseDelay: 1000 });
        if (!cancelled) setData(d);
      } catch (err) {
        if (cancelled) return;
        const status = getApiErrorStatus(err);
        const code = getApiErrorCode(err);
        if (status === 404) setError('Ainda não há dados suficientes.');
        else if (typeof status === 'number' && status >= 500) setError('Servidor temporariamente indisponível. Tente novamente.');
        else if (code === 'NETWORK_ERROR') setError('Erro de rede — verifique a conexão.');
        else setError('Não foi possível carregar o desempenho recente.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchPerformance();
    return () => { cancelled = true; };
  }, [userId, refreshTrigger, retryKey]);

  if (loading) {
    return (
      <div className={`surface-soft p-4 ${className}`} aria-busy="true" aria-label="Carregando desempenho">
        <div className="animate-pulse">
          <div className="mb-3 h-4 w-3/4 rounded bg-white/[0.06]" />
          <div className="mb-3 h-24 rounded bg-white/[0.06]" />
          <div className="h-3 w-1/2 rounded bg-white/[0.06]" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className={`surface-soft p-4 ${className}`} role="alert" data-testid="recent-performance">
        <h3 className="mb-2 text-sm font-semibold text-gray-200">Desempenho recente</h3>
        <p className="text-sm text-gray-400">{error || 'Sem dados de desempenho ainda.'}</p>
        {error && (
          <button type="button" onClick={() => setRetryKey((k) => k + 1)} className="btn btn-secondary mt-3 min-h-9 text-xs">
            Tentar novamente
          </button>
        )}
      </div>
    );
  }

  const { metrics, recent_responses } = data;

  const calculateMovingAverage = (responses: boolean[], windowSize: number = 5) => {
    const avgs: number[] = [];
    for (let i = 0; i < responses.length; i++) {
      const start = Math.max(0, i - windowSize + 1);
      const win = responses.slice(start, i + 1);
      avgs.push(win.reduce((s, v) => s + (v ? 1 : 0), 0) / win.length);
    }
    return avgs;
  };

  const movingAverages = calculateMovingAverage(recent_responses.map((r) => r.was_correct));

  const height = 80;
  const plotLeft = 10;
  const plotRight = 260;
  const paddingY = 10;
  const chartW = plotRight - plotLeft;
  const chartH = height - 2 * paddingY;

  const generateSparklinePath = () => {
    if (movingAverages.length === 0) return '';
    if (movingAverages.length === 1) {
      const avg = movingAverages[0];
      const y = height - paddingY - avg * chartH;
      const x1 = plotLeft;
      const x2 = plotRight;
      return `M ${x1},${y} L ${x2},${y}`;
    }
    return movingAverages
      .map((avg, index) => {
        const x = plotLeft + (index / (movingAverages.length - 1)) * chartW;
        const y = height - paddingY - avg * chartH;
        return `${index === 0 ? 'M' : 'L'} ${x},${y}`;
      })
      .join(' ');
  };

  const sparklinePath = generateSparklinePath();
  const sparklineFill = sparklinePath ? `${sparklinePath} L ${plotRight},${height - paddingY} L ${plotLeft},${height - paddingY} Z` : '';

  const trendInfo =
    metrics.trend_direction === 'improving'
      ? { text: 'Tendência: melhorando', icon: '↗', color: 'text-emerald-300' }
      : metrics.trend_direction === 'declining'
        ? { text: 'Tendência: em queda', icon: '↘', color: 'text-red-300' }
        : metrics.trend_direction === 'stable'
          ? { text: 'Tendência: estável', icon: '→', color: 'text-gray-300' }
          : metrics.trend_direction === 'insufficient_data'
            ? { text: 'Coletando mais dados', icon: '…', color: 'text-gray-400' }
            : null;

  const recentAccuracy = Number.isFinite(metrics.accuracy_recent)
    ? Math.min(1, Math.max(0, metrics.accuracy_recent))
    : 0;
  const summaryText = `Precisão recente ${(recentAccuracy * 100).toFixed(0)}% em ${metrics.session_cards} cards. ${trendInfo?.text ?? ''}`.trim();

  return (
    <div className={`surface-soft p-4 ${className}`} data-testid="recent-performance">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-200">Desempenho recente</h3>
        <InfoTooltip label="Sobre este gráfico">Média móvel de acertos nas últimas respostas (escala 0–100%).</InfoTooltip>
      </div>

      <div
        className="mb-3 flex h-20 items-center justify-center"
        role="img"
        aria-label={`Gráfico de desempenho recente: ${summaryText}`}
      >
        <svg width="100%" height="80" viewBox="0 0 300 80" aria-hidden="true">
          <line x1={plotLeft} y1="10" x2={plotRight} y2="10" stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
          <line x1={plotLeft} y1="40" x2={plotRight} y2="40" stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
          <line x1={plotLeft} y1="70" x2={plotRight} y2="70" stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
          <text x="266" y="14" fill="#66758c" fontSize="9" textAnchor="start">100%</text>
          <text x="266" y="44" fill="#66758c" fontSize="9" textAnchor="start">50%</text>
          <text x="266" y="74" fill="#66758c" fontSize="9" textAnchor="start">0%</text>
          {sparklineFill && <path d={sparklineFill} fill="rgba(102,119,245,0.10)" />}
          {sparklinePath && <path d={sparklinePath} fill="none" stroke="#6677f5" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
        </svg>
      </div>

      <details className="mb-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2">
        <summary className="cursor-pointer text-xs font-medium text-gray-300">Ver dados em tabela</summary>
        <div className="mt-2 text-xs text-gray-400">
          <p>{summaryText}</p>
          <p className="mt-1">Tempo médio de resposta: {Math.round(Math.max(0, Number.isFinite(metrics.avg_response_time_ms) ? metrics.avg_response_time_ms : 0) / 1000)}s</p>
        </div>
      </details>

      <div className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <div className="text-xs text-gray-400">Precisão (últimos {metrics.session_cards} cards)</div>
          <div className="flex items-center gap-1.5 text-lg font-semibold tabular-nums text-gray-100">
            {(recentAccuracy * 100).toFixed(0)}%
            {trendInfo && <span className={trendInfo.color} aria-hidden="true">{trendInfo.icon}</span>}
            {trendInfo && <span className={`text-xs font-normal ${trendInfo.color}`}>{trendInfo.text}</span>}
          </div>
        </div>
        <div>
          <div className="text-xs text-gray-400">Tempo médio</div>
          <div className="text-lg font-semibold tabular-nums text-gray-100">
            {Math.round(Math.max(0, Number.isFinite(metrics.avg_response_time_ms) ? metrics.avg_response_time_ms : 0) / 1000)}s
          </div>
        </div>
      </div>
    </div>
  );
};

export default RecentPerformanceChart;
