/** Frequência da palavra — gráfico honesto com curva de referência rotulada. */
import React, { useEffect, useMemo, useState } from 'react';

import { insightsApi, type WordInsightResponse } from '../services/apiInsights';
import { getApiErrorCode, getApiErrorStatus } from '../services/apiErrors';
import { withRetry } from '../utils/apiUtils';
import InfoTooltip from './InfoTooltip';

interface CoveragePoint {
  rank: number;
  coverage_pct: number;
}

interface WordFrequencyInsightProps {
  userId?: string;
  cardId?: string;
  wordId?: string;
  refreshTrigger?: number;
  className?: string;
}

// Curva de referência (estimativa ilustrativa, não dado medido)
const REFERENCE_COVERAGE: CoveragePoint[] = [
  { rank: 1, coverage_pct: 5.0 },
  { rank: 10, coverage_pct: 25.0 },
  { rank: 100, coverage_pct: 55.0 },
  { rank: 500, coverage_pct: 70.0 },
  { rank: 1000, coverage_pct: 80.0 },
  { rank: 5000, coverage_pct: 92.0 },
  { rank: 10000, coverage_pct: 99.0 },
];

const WordFrequencyInsight: React.FC<WordFrequencyInsightProps> = ({
  cardId,
  wordId,
  refreshTrigger,
  className = '',
}) => {
  const [insight, setInsight] = useState<WordInsightResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const id = wordId || cardId;
    if (!id) return;

    const fetchInsight = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = wordId
          ? await withRetry(() => insightsApi.getWordInsights(wordId), { maxRetries: 2, baseDelay: 1000 })
          : await withRetry(() => insightsApi.getWordInsightsByCard(id), { maxRetries: 2, baseDelay: 1000 });
        if (!cancelled) setInsight(data);
      } catch (err) {
        if (cancelled) return;
        const status = getApiErrorStatus(err);
        const code = getApiErrorCode(err);
        if (status === 404) setError('Sem dados de frequência para esta palavra.');
        else if (typeof status === 'number' && status >= 500) setError('Servidor temporariamente indisponível. Tente novamente.');
        else if (code === 'NETWORK_ERROR') setError('Erro de rede — verifique a conexão.');
        else setError('Não foi possível carregar a frequência desta palavra.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchInsight();
    return () => { cancelled = true; };
  }, [cardId, wordId, refreshTrigger, retryKey]);

  const coverageCurve = useMemo(() => {
    if (!insight || !insight.rank || insight.coverage_pct === undefined) return [];
    const { rank, coverage_pct } = insight;
    let inserted = false;
    const points: CoveragePoint[] = [];
    for (const point of REFERENCE_COVERAGE) {
      if (!inserted && rank < point.rank) {
        points.push({ rank, coverage_pct: coverage_pct ?? 0 });
        inserted = true;
      }
      points.push(point);
    }
    if (!inserted) points.push({ rank, coverage_pct: coverage_pct ?? 0 });
    let maxCoverage = 0;
    return points.map((p) => {
      maxCoverage = Math.max(maxCoverage, p.coverage_pct);
      return { ...p, coverage_pct: maxCoverage };
    });
  }, [insight]);

  const chartWidth = 320;
  const chartHeight = 180;
  const padding = { top: 20, right: 40, bottom: 50, left: 40 };
  const plotWidth = chartWidth - padding.left - padding.right;
  const plotHeight = chartHeight - padding.top - padding.bottom;

  const xScale = (rank: number) => {
    const logRank = Math.log10(Math.max(1, rank));
    return padding.left + (logRank / 4) * plotWidth;
  };

  const yScale = (coverage: number) => padding.top + plotHeight - (coverage / 100) * plotHeight;

  const formatRankLabel = (rank: number) => (rank >= 1000 ? `${rank / 1000}k` : String(rank));

  const generatePath = () =>
    coverageCurve.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xScale(p.rank)},${yScale(p.coverage_pct)}`).join(' ');

  const generateAreaPath = () => {
    const curve = generatePath();
    const br = `${padding.left + plotWidth},${padding.top + plotHeight}`;
    const bl = `${padding.left},${padding.top + plotHeight}`;
    return `${curve} L ${br} L ${bl} Z`;
  };

  const topPercent = insight?.rank ? ((insight.rank / 10000) * 100).toFixed(1) : '0';

  const getFrequencyDescription = (rank: number) => {
    if (rank <= 500) return 'Entre as 500 palavras mais frequentes do inglês.';
    if (rank <= 3000) return 'Palavra bastante comum no dia a dia.';
    return 'Palavra menos frequente, mas útil de conhecer.';
  };

  if (loading) {
    return (
      <div className={`surface-soft p-4 ${className}`} aria-busy="true" aria-label="Carregando frequência">
        <div className="animate-pulse">
          <div className="mb-3 h-4 w-3/4 rounded bg-white/[0.06]" />
          <div className="mb-3 h-44 rounded bg-white/[0.06]" />
          <div className="h-3 w-2/3 rounded bg-white/[0.06]" />
        </div>
      </div>
    );
  }

  if (error || !insight) {
    return (
      <div className={`surface-soft p-4 ${className}`} role="alert" data-testid="frequency-chart">
        <h3 className="mb-2 text-sm font-semibold text-gray-200">Quão comum é esta palavra?</h3>
        <p className="text-sm text-gray-400">{error || 'Dados de frequência indisponíveis para esta palavra.'}</p>
        {error && (
          <button type="button" onClick={() => setRetryKey((k) => k + 1)} className="btn btn-secondary mt-3 min-h-9 text-xs">
            Tentar novamente
          </button>
        )}
      </div>
    );
  }

  const { word, rank, coverage_pct } = insight;
  const currentX = xScale(rank || 1);
  const currentY = yScale(coverage_pct || 0);
  const sumario = `${word}: posição ${rank} (top ${topPercent}%), cobertura ${(coverage_pct ?? 0).toFixed(1)}%`;

  return (
    <div className={`surface-soft p-4 ${className}`} data-testid="frequency-chart">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-200">Quão comum é esta palavra?</h3>
        <InfoTooltip label="Sobre este gráfico">A curva tracejada é uma estimativa de referência de cobertura; só o ponto da palavra é dado real.</InfoTooltip>
      </div>

      <div
        className="mb-4"
        role="img"
        aria-label={`Gráfico de frequência: ${sumario}. Curva de referência tracejada.`}
      >
        <svg width={chartWidth} height={chartHeight} viewBox={`0 0 ${chartWidth} ${chartHeight}`} className="w-full">
          {[0, 25, 50, 75, 100].map((pct) => (
            <line key={`gh-${pct}`} x1={padding.left} y1={yScale(pct)} x2={padding.left + plotWidth} y2={yScale(pct)} stroke="rgba(255,255,255,0.08)" strokeWidth="1" strokeDasharray="2,2" />
          ))}
          {[1, 10, 100, 1000, 10000].map((r) => (
            <line key={`gv-${r}`} x1={xScale(r)} y1={padding.top} x2={xScale(r)} y2={padding.top + plotHeight} stroke="rgba(255,255,255,0.08)" strokeWidth="1" strokeDasharray="2,2" />
          ))}

          <path d={generateAreaPath()} fill="url(#coverageGradient)" opacity={0.18} />
          <path d={generatePath()} fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" strokeDasharray="6,4" />

          <circle cx={currentX} cy={currentY} r="5" fill="#6677f5" stroke="#eef2ff" strokeWidth="2" />
          <line x1={currentX} y1={currentY} x2={currentX} y2={padding.top + plotHeight} stroke="#6677f5" strokeWidth="1" strokeDasharray="4,2" opacity={0.7} />

          {[0, 25, 50, 75, 100].map((pct) => (
            <text key={`ly-${pct}`} x={padding.left - 8} y={yScale(pct) + 4} textAnchor="end" fill="#8d9bb0" fontSize="10">
              {pct}%
            </text>
          ))}
          {[1, 10, 100, 1000, 10000].map((r) => (
            <text key={`lx-${r}`} x={xScale(r)} y={padding.top + plotHeight + 18} textAnchor="middle" fill="#8d9bb0" fontSize="10">
              {formatRankLabel(r)}
            </text>
          ))}

          <defs>
            <linearGradient id="coverageGradient" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#6677f5" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#6677f5" stopOpacity="0.04" />
            </linearGradient>
          </defs>
        </svg>
        <p className="mt-1 text-center text-xs text-gray-500">Curva de referência (estimativa) · eixo X em escala logarítmica</p>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-base font-semibold text-white">{word}</span>
          <span className="text-sm tabular-nums text-gray-400">posição #{rank}</span>
        </div>
        <p className="text-sm text-gray-300">
          Top <span className="font-semibold text-primary-300">{topPercent}%</span> · cobertura até aqui{' '}
          <span className="font-semibold text-emerald-300">{(coverage_pct ?? 0).toFixed(1)}%</span>
        </p>
        <p className="text-xs italic text-gray-400">{getFrequencyDescription(rank || 0)}</p>
      </div>
    </div>
  );
};

export default WordFrequencyInsight;
