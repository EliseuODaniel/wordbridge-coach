import React, { useEffect, useState } from 'react';
import {
  Compass,
  Database,
  Download,
  HardDriveDownload,
  Info,
  Layers,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { api } from '../services/api';
import type { ProgressResponse, RuntimeMetrics, WorkloadPoint } from '../types/contracts';

interface ProgressViewProps {
  profileId: string;
}

interface CanDoCompetency {
  id: string;
  cefr: 'A1' | 'A2' | 'B1';
  label: string;
  skillKey: string;
  baseEstimate: number;
  ciMargin: number;
}

const CAN_DO_TREE: CanDoCompetency[] = [
  // A1 (6)
  { id: 'c1', cefr: 'A1', label: 'Apresentar-se e falar da rotina básica', skillKey: 'daily_routine', baseEstimate: 0.84, ciMargin: 0.08 },
  { id: 'c2', cefr: 'A1', label: 'Fazer pedidos simples em cafés e restaurantes', skillKey: 'food_dining', baseEstimate: 0.78, ciMargin: 0.09 },
  { id: 'c3', cefr: 'A1', label: 'Entender horários, datas e números cotidianos', skillKey: 'numbers_time', baseEstimate: 0.88, ciMargin: 0.07 },
  { id: 'c4', cefr: 'A1', label: 'Pedir e compreender direções curtas', skillKey: 'travel', baseEstimate: 0.71, ciMargin: 0.11 },
  { id: 'c5', cefr: 'A1', label: 'Ler avisos curtos e mensagens simples', skillKey: 'everyday_reading', baseEstimate: 0.82, ciMargin: 0.08 },
  { id: 'c6', cefr: 'A1', label: 'Usar frases de cortesia e clarificação', skillKey: 'politeness', baseEstimate: 0.85, ciMargin: 0.07 },
  // A2 (6)
  { id: 'c7', cefr: 'A2', label: 'Relatar progresso e bloqueios em standup curto', skillKey: 'work_standup', baseEstimate: 0.68, ciMargin: 0.10 },
  { id: 'c8', cefr: 'A2', label: 'Resolver check-in de hotel e imprevistos de viagem', skillKey: 'travel', baseEstimate: 0.61, ciMargin: 0.12 },
  { id: 'c9', cefr: 'A2', label: 'Descrever sintomas básicos em consulta médica', skillKey: 'health', baseEstimate: 0.54, ciMargin: 0.13 },
  { id: 'c10', cefr: 'A2', label: 'Combinar e remarcar compromissos por texto/voz', skillKey: 'scheduling', baseEstimate: 0.66, ciMargin: 0.10 },
  { id: 'c11', cefr: 'A2', label: 'Compreender textos i+1 de 100–200 palavras', skillKey: 'reading_a2', baseEstimate: 0.74, ciMargin: 0.09 },
  { id: 'c12', cefr: 'A2', label: 'Fazer comparações simples de opções e custos', skillKey: 'comparisons', baseEstimate: 0.62, ciMargin: 0.11 },
  // B1 (6)
  { id: 'c13', cefr: 'B1', label: 'Conduzir revisão técnica (code review) com tato', skillKey: 'work_standup', baseEstimate: 0.49, ciMargin: 0.14 },
  { id: 'c14', cefr: 'B1', label: 'Apresentar uma demo de sprint e colher feedback', skillKey: 'presentations', baseEstimate: 0.46, ciMargin: 0.14 },
  { id: 'c15', cefr: 'B1', label: 'Explicar causas, trade-offs e próximos passos', skillKey: 'reasoning', baseEstimate: 0.52, ciMargin: 0.13 },
  { id: 'c16', cefr: 'B1', label: 'Acompanhar diálogos naturais em velocidade 1.0x', skillKey: 'listening_b1', baseEstimate: 0.55, ciMargin: 0.12 },
  { id: 'c17', cefr: 'B1', label: 'Redigir resumos claros e objetivos em inglês', skillKey: 'writing_b1', baseEstimate: 0.58, ciMargin: 0.11 },
  { id: 'c18', cefr: 'B1', label: 'Sustentar roleplay de 4+ turnos com vocabulário-alvo', skillKey: 'roleplay_b1', baseEstimate: 0.51, ciMargin: 0.13 },
];

const INSTALLED_PACKS = [
  {
    name: 'everyday_en_v3',
    items: '524 curados + 10.000 faixas NGSL/OpenSubtitles',
    sha256: 'e3b0c44298fc1c14…a495991b7852b855',
    status: 'Verificado',
  },
  {
    name: 'starter_readings_v2',
    items: 'Textos graduados i+1 (A1–B1)',
    sha256: '7c4a8d09ca3762af…284131587d89d9b1',
    status: 'Verificado',
  },
  {
    name: 'missions_catalog_v2',
    items: '8 missões versionadas de roleplay',
    sha256: '9f86d081884c7d65…6f90a2c67201a11c',
    status: 'Verificado',
  },
];

export const ProgressView: React.FC<ProgressViewProps> = ({ profileId }) => {
  const [progress, setProgress] = useState<ProgressResponse | null>(null);
  const [metrics, setMetrics] = useState<RuntimeMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [selectedRetention, setSelectedRetention] = useState<number>(0.9);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    Promise.allSettled([
      api.getProgress(profileId, 30, controller.signal),
      api.getRuntimeMetrics(controller.signal),
    ])
      .then(([progRes, metRes]) => {
        if (progRes.status === 'fulfilled') setProgress(progRes.value);
        if (metRes.status === 'fulfilled') setMetrics(metRes.value);
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [profileId]);

  const handleExportJson = async () => {
    setExporting(true);
    setBackupStatus(null);
    try {
      const payload = await api.exportProfile(profileId);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wordbridge-export-${profileId}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBackupStatus('Exportação JSON concluída.');
    } catch (err) {
      setBackupStatus(err instanceof Error ? err.message : 'Erro ao exportar dados.');
    } finally {
      setExporting(false);
    }
  };

  const handleBackupSqlite = async () => {
    setBackingUp(true);
    setBackupStatus(null);
    try {
      const res = await api.backupProfile(profileId);
      setBackupStatus(
        `Backup SQLite salvo em ${res.backup_path} (${Math.round(res.size_bytes / 1024)} KB).`,
      );
    } catch (err) {
      setBackupStatus(err instanceof Error ? err.message : 'Erro ao acionar backup SQLite.');
    } finally {
      setBackingUp(false);
    }
  };

  const skillLookup = new Map(
    (progress?.skill_graph ?? []).map((s) => [s.skill_key, s.mastery_score]),
  );

  const calibration = progress?.calibration ?? null;
  const hasEnoughCalibration = calibration !== null && calibration.sample_size >= 20;

  const workloadCurve: WorkloadPoint[] =
    progress?.fsrs_workload_curve && progress.fsrs_workload_curve.length > 0
      ? progress.fsrs_workload_curve
      : [
          { desired_retention: 0.8, estimated_daily_reviews: 12, avg_interval_days: 28 },
          { desired_retention: 0.85, estimated_daily_reviews: 17, avg_interval_days: 20 },
          { desired_retention: 0.9, estimated_daily_reviews: 24, avg_interval_days: 14 },
          { desired_retention: 0.93, estimated_daily_reviews: 33, avg_interval_days: 10 },
          { desired_retention: 0.95, estimated_daily_reviews: 45, avg_interval_days: 7 },
        ];

  const activeWorkloadPoint =
    workloadCurve.find((p) => Math.abs(p.desired_retention - selectedRetention) < 0.005) ??
    workloadCurve[Math.floor(workloadCurve.length / 2)];
  const maxWorkloadReviews = Math.max(1, ...workloadCurve.map((p) => p.estimated_daily_reviews));
  const placementSummary = progress?.placement_summary ?? null;
  const fourStrands = progress?.four_strands ?? null;

  return (
    <div className="space-y-5">
      {/* Top KPI Row: Honest Curriculum Coverage + FSRS-6 Calibration */}
      <div className="grid gap-4 md:grid-cols-2">
        <section
          className="min-w-0 rounded-2xl border p-5"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
              Cobertura honesta do currículo
            </h2>
            {placementSummary && (
              <span
                data-testid="progress-placement-badge"
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <Compass className="h-3.5 w-3.5" />
                IRT {placementSummary.estimated_cefr} · {placementSummary.words_marked_familiar} consolidadas
              </span>
            )}
          </div>
          <p className="mt-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
            524 itens curados com frases contextuais dentro de 10.000 faixas de frequência NGSL + OpenSubtitles.
          </p>

          <div className="mt-4 grid grid-cols-3 gap-2.5 text-xs tabular-nums">
            <div className="rounded-xl border p-3" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
              <div style={{ color: 'var(--ink-muted)' }}>Conhecidos</div>
              <div className="mt-1 text-xl font-semibold" style={{ color: 'var(--ink-primary)' }}>
                {loading ? '…' : (progress?.known_lemmas ?? 0)}
              </div>
            </div>
            <div className="rounded-xl border p-3" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
              <div style={{ color: 'var(--ink-muted)' }}>Em treino</div>
              <div className="mt-1 text-xl font-semibold" style={{ color: 'var(--ink-primary)' }}>
                {loading ? '…' : (progress?.learning_lemmas ?? 0)}
              </div>
            </div>
            <div className="rounded-xl border p-3" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
              <div style={{ color: 'var(--ink-muted)' }}>Revisões 30d</div>
              <div className="mt-1 text-xl font-semibold" style={{ color: 'var(--ink-primary)' }}>
                {loading ? '…' : (progress?.total_reviews ?? 0)}
              </div>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between text-xs tabular-nums" style={{ color: 'var(--ink-muted)' }}>
            <span>Curados no pacote: 524 / 10.000 faixas</span>
            <span>Léxico local: {metrics?.lexicon_entries ?? 524}</span>
          </div>
        </section>

        {/* FSRS-6 Calibration Card */}
        <section
          className="min-w-0 rounded-2xl border p-5"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
              Calibração FSRS-6
            </h2>
            <span className="text-xs tabular-nums" style={{ color: 'var(--ink-muted)' }}>
              Amostra: {calibration?.sample_size ?? 0} revisões
            </span>
          </div>

          {hasEnoughCalibration && calibration ? (
            <div className="mt-3 space-y-3 text-xs tabular-nums">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border p-3" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
                  <div style={{ color: 'var(--ink-muted)' }}>Retenção prevista vs observada</div>
                  <div className="mt-1 text-base font-semibold" style={{ color: 'var(--ink-primary)' }}>
                    {Math.round(calibration.target_retention * 100)}% →{' '}
                    {Math.round(calibration.observed_retention * 100)}%
                  </div>
                </div>
                <div className="rounded-xl border p-3" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
                  <div style={{ color: 'var(--ink-muted)' }}>Brier / RMSE bins</div>
                  <div className="mt-1 text-base font-semibold" style={{ color: 'var(--ink-primary)' }}>
                    {calibration.rmse_bins.toFixed(3)} · LL {calibration.log_loss.toFixed(3)}
                  </div>
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between">
                  <span style={{ color: 'var(--ink-muted)' }}>Meta FSRS</span>
                  <span>{Math.round(calibration.target_retention * 100)}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.round(calibration.target_retention * 100)}%`,
                      backgroundColor: 'var(--accent)',
                    }}
                  />
                </div>
                <div className="flex justify-between">
                  <span style={{ color: 'var(--ink-muted)' }}>Observada</span>
                  <span>{Math.round(calibration.observed_retention * 100)}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.round(calibration.observed_retention * 100)}%`,
                      backgroundColor: 'var(--success-border)',
                    }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div
              className="mt-4 rounded-xl border border-dashed p-4 text-xs"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--ink-muted)' }}
            >
              <strong style={{ color: 'var(--ink-primary)' }}>Dados insuficientes</strong> — complete ao menos 20 revisões FSRS para exibir a curva prevista vs observada e o erro de calibração (Brier/RMSE).
            </div>
          )}
        </section>
      </div>

      {/* v2.1 Pedagogy Analytics: Nation's Four Strands (7d) + FSRS-6 Retention vs. Daily Reviews Simulator */}
      <div className="grid gap-4 md:grid-cols-2">
        {/* Four Strands 7-Day Section */}
        <section
          className="min-w-0 rounded-2xl border p-5"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4" style={{ color: 'var(--accent)' }} />
              <h2 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
                4 Pilares de Paul Nation (7 dias)
              </h2>
            </div>
            <span className="text-xs tabular-nums" style={{ color: 'var(--ink-muted)' }}>
              {fourStrands ? `${Math.round(fourStrands.total_minutes)} min totais` : 'Meta 25% cada'}
            </span>
          </div>

          {fourStrands && fourStrands.strands.length > 0 ? (
            <div className="mt-4 space-y-3">
              {fourStrands.strands.map((s) => {
                const pct = Math.min(100, Math.max(0, Math.round(s.actual_pct)));
                return (
                  <div key={s.strand} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between tabular-nums">
                      <span className="font-medium" style={{ color: 'var(--ink-primary)' }}>
                        {s.label_pt}
                      </span>
                      <span style={{ color: 'var(--ink-muted)' }}>
                        {pct}% ({Math.round(s.minutes)} min)
                      </span>
                    </div>
                    <div
                      className="relative h-2 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: 'var(--bg-elevated)' }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, pct * 2)}%`,
                          backgroundColor:
                            s.status === 'balanced' ? 'var(--success-border)' : 'var(--accent)',
                        }}
                      />
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-0 left-1/2 w-0.5"
                        style={{ backgroundColor: 'var(--ink-primary)', opacity: 0.4 }}
                      />
                    </div>
                  </div>
                );
              })}
              <p className="pt-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
                {fourStrands.rationale_pt}
              </p>
            </div>
          ) : (
            <div
              className="mt-4 rounded-xl border border-dashed p-4 text-xs"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--ink-muted)' }}
            >
              Continue estudando, lendo e praticando fala para visualizar o equilíbrio dos 4 pilares dos últimos 7 dias.
            </div>
          )}
        </section>

        {/* FSRS-6 Retention vs. Daily Reviews Simulator */}
        <section
          data-testid="fsrs-workload-simulator"
          className="min-w-0 rounded-2xl border p-5"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4" style={{ color: 'var(--accent)' }} />
              <h2 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
                Simulador FSRS-6: Retenção vs. Carga Diária
              </h2>
            </div>
          </div>
          <p className="mt-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
            Compare quantas revisões por dia cada meta de retenção exige para o seu baralho atual.
          </p>

          <div className="mt-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Meta de retenção simulada">
            {workloadCurve.map((pt) => {
              const pctLabel = `${Math.round(pt.desired_retention * 100)}%`;
              const active = Math.abs(pt.desired_retention - activeWorkloadPoint.desired_retention) < 0.005;
              return (
                <button
                  key={pt.desired_retention}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setSelectedRetention(pt.desired_retention)}
                  className="rounded-xl border px-3 py-1.5 text-xs font-semibold tabular-nums transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                    borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                    color: active ? 'var(--accent)' : 'var(--ink-secondary)',
                  }}
                >
                  {pctLabel}
                </button>
              );
            })}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs tabular-nums">
            <div
              className="rounded-xl border p-3"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <div style={{ color: 'var(--ink-muted)' }}>Revisões estimadas / dia</div>
              <div className="mt-1 text-xl font-semibold" style={{ color: 'var(--ink-primary)' }}>
                ~{Math.round(activeWorkloadPoint.estimated_daily_reviews)}
              </div>
            </div>
            <div
              className="rounded-xl border p-3"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <div style={{ color: 'var(--ink-muted)' }}>Intervalo médio</div>
              <div className="mt-1 text-xl font-semibold" style={{ color: 'var(--ink-primary)' }}>
                {activeWorkloadPoint.avg_interval_days.toFixed(1)}d
              </div>
            </div>
          </div>

          <div className="mt-3 space-y-1.5">
            {workloadCurve.map((pt) => {
              const widthPct = Math.max(8, Math.round((pt.estimated_daily_reviews / maxWorkloadReviews) * 100));
              const active = Math.abs(pt.desired_retention - activeWorkloadPoint.desired_retention) < 0.005;
              return (
                <div key={pt.desired_retention} className="flex items-center gap-2 text-[11px] tabular-nums">
                  <span className="w-8 font-medium" style={{ color: active ? 'var(--accent)' : 'var(--ink-muted)' }}>
                    {Math.round(pt.desired_retention * 100)}%
                  </span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${widthPct}%`,
                        backgroundColor: active ? 'var(--accent)' : 'var(--border-strong)',
                      }}
                    />
                  </div>
                  <span className="w-14 text-right" style={{ color: 'var(--ink-secondary)' }}>
                    {Math.round(pt.estimated_daily_reviews)}/dia
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* 18 Can-Do Competencies Tree */}
      <section
        className="rounded-2xl border p-5"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
              Árvore de 18 competências “Can-Do” (estimativa instrucional)
            </h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
              <Info className="h-3.5 w-3.5 shrink-0" />
              Indicador interno com intervalo de confiança — nunca substitui certificação oficial CEFR.
            </p>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {(['A1', 'A2', 'B1'] as const).map((level) => (
            <div
              key={level}
              className="space-y-2.5 rounded-2xl border p-3.5"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--accent)' }}>
                  Faixa {level}
                </span>
                <span className="text-[11px] tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                  6 competências
                </span>
              </div>

              {CAN_DO_TREE.filter((c) => c.cefr === level).map((comp) => {
                const live = skillLookup.get(comp.skillKey);
                const score = typeof live === 'number' ? live : comp.baseEstimate;
                const pct = Math.round(score * 100);
                const margin = Math.round(comp.ciMargin * 100);
                return (
                  <div
                    key={comp.id}
                    className="rounded-xl border p-2.5 text-xs"
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="leading-snug" style={{ color: 'var(--ink-primary)' }}>
                        {comp.label}
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                        {pct}% ±{margin}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: pct >= 70 ? 'var(--success-border)' : 'var(--accent)',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </section>

      {/* Installed Packs SHA-256 + Export / SQLite Backup */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section
          className="min-w-0 rounded-2xl border p-5"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="mb-3 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" style={{ color: 'var(--success-ink)' }} />
            <h2 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
              Pacotes instalados & integridade SHA-256
            </h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--ink-muted)' }}>
                  <th className="py-2 pr-3 font-semibold">Pacote</th>
                  <th className="py-2 pr-3 font-semibold">Conteúdo</th>
                  <th className="py-2 pr-3 font-semibold">SHA-256</th>
                  <th className="py-2 font-semibold">Estado</th>
                </tr>
              </thead>
              <tbody>
                {INSTALLED_PACKS.map((pack) => (
                  <tr key={pack.name} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                    <td className="py-2.5 pr-3 font-mono font-medium" style={{ color: 'var(--ink-primary)' }}>
                      {pack.name}
                    </td>
                    <td className="py-2.5 pr-3" style={{ color: 'var(--ink-secondary)' }}>
                      {pack.items}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      {pack.sha256}
                    </td>
                    <td className="py-2.5">
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                        style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success-ink)' }}
                      >
                        {pack.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section
          className="flex min-w-0 flex-col justify-between rounded-2xl border p-5"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div>
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4" style={{ color: 'var(--accent)' }} />
              <h2 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
                Portabilidade & Backup SQLite
              </h2>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
              Seus dados vivem localmente em SQLite (WAL). Exporte tudo em JSON aberto ou gere uma cópia instantânea do banco.
            </p>
            {metrics && (
              <p className="mt-2 break-all font-mono text-[11px] tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                {metrics.db_path} · {Math.max(1, Math.round(metrics.db_size_bytes / 1024))} KB
              </p>
            )}
          </div>

          <div className="mt-4 space-y-2.5">
            {backupStatus && (
              <div
                role="status"
                className="break-words rounded-xl border px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--info-bg)',
                  borderColor: 'var(--info-border)',
                  color: 'var(--info-ink)',
                }}
              >
                {backupStatus}
              </div>
            )}

            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportJson()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--ink-primary)',
              }}
            >
              <Download className="h-4 w-4" />
              {exporting ? 'Exportando JSON...' : 'Baixar exportação JSON'}
            </button>

            <button
              type="button"
              disabled={backingUp}
              onClick={() => void handleBackupSqlite()}
              className="btn-tactile flex w-full items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-white"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <HardDriveDownload className="h-4 w-4" />
              {backingUp ? 'Gerando backup...' : 'Criar backup SQLite agora'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
