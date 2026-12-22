import React, { useState } from 'react';
import { Check, Pencil, Plus, Trash2, User, X } from 'lucide-react';
import type { Profile, ProfileCreateInput, ProfileUpdateInput } from '../types/contracts';

interface ProfileModalProps {
  open: boolean;
  profiles: Profile[];
  activeProfile: Profile | null;
  onClose: () => void;
  onSelect: (profileId: string) => void;
  onCreate: (input: ProfileCreateInput) => Promise<void>;
  onUpdate: (id: string, input: ProfileUpdateInput) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const CEFR_OPTIONS = ['A1', 'A2', 'B1', 'B2', 'C1'];

export const ProfileModal: React.FC<ProfileModalProps> = ({
  open,
  profiles,
  activeProfile,
  onClose,
  onSelect,
  onCreate,
  onUpdate,
  onDelete,
}) => {
  const [mode, setMode] = useState<'list' | 'create' | 'edit'>('list');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [cefrTarget, setCefrTarget] = useState('B1');
  const [dailyNewLimit, setDailyNewLimit] = useState(15);
  const [dailyReviewLimit, setDailyReviewLimit] = useState(100);
  const [desiredRetention, setDesiredRetention] = useState(0.9);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const openCreate = () => {
    setMode('create');
    setEditingId(null);
    setName('');
    setCefrTarget('B1');
    setDailyNewLimit(15);
    setDailyReviewLimit(100);
    setDesiredRetention(0.9);
    setError(null);
  };

  const openEdit = (profile: Profile) => {
    setMode('edit');
    setEditingId(profile.id);
    setName(profile.name);
    setCefrTarget(profile.cefr_target);
    setDailyNewLimit(profile.daily_new_limit);
    setDailyReviewLimit(profile.daily_review_limit);
    setDesiredRetention(profile.desired_retention);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Informe um nome para o perfil.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (mode === 'create') {
        await onCreate({
          name: trimmed,
          native_lang: 'pt-BR',
          target_lang: 'en',
          cefr_target: cefrTarget,
          daily_new_limit: dailyNewLimit,
          daily_review_limit: dailyReviewLimit,
          desired_retention: desiredRetention,
        });
      } else if (mode === 'edit' && editingId) {
        await onUpdate(editingId, {
          name: trimmed,
          cefr_target: cefrTarget,
          daily_new_limit: dailyNewLimit,
          daily_review_limit: dailyReviewLimit,
          desired_retention: desiredRetention,
        });
      }
      setMode('list');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar o perfil.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (profile: Profile) => {
    if (profiles.length <= 1) {
      setError('Mantenha ao menos um perfil ativo.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onDelete(profile.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir perfil.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Gerenciar perfis de estudo"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border p-5 shadow-xl"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold" style={{ color: 'var(--ink-primary)' }}>
              {mode === 'list'
                ? 'Perfis de estudo'
                : mode === 'create'
                  ? 'Novo perfil'
                  : 'Editar perfil'}
            </h2>
            <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
              Cada perfil mantém sua própria fila FSRS-6 e leituras.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal de perfis"
            className="rounded-lg p-1.5"
            style={{ color: 'var(--ink-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div
            className="mb-3 rounded-xl border px-3 py-2 text-xs"
            style={{
              backgroundColor: 'var(--amber-bg)',
              borderColor: 'var(--amber-border)',
              color: 'var(--amber-ink)',
            }}
          >
            {error}
          </div>
        )}

        {mode === 'list' ? (
          <div className="space-y-2.5">
            {profiles.map((profile) => {
              const isActive = activeProfile?.id === profile.id;
              return (
                <div
                  key={profile.id}
                  className="flex items-center justify-between gap-2 rounded-xl border p-3"
                  style={{
                    backgroundColor: isActive ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                    borderColor: isActive ? 'var(--accent)' : 'var(--border-subtle)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(profile.id);
                      onClose();
                    }}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
                      style={{
                        backgroundColor: 'var(--accent)',
                        color: '#ffffff',
                      }}
                    >
                      {profile.name.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
                        <span className="truncate">{profile.name}</span>
                        {isActive && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />}
                      </div>
                      <div className="text-xs tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                        Meta {profile.cefr_target} · {profile.daily_new_limit} novos/dia · Retenção{' '}
                        {Math.round(profile.desired_retention * 100)}%
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(profile)}
                      aria-label={`Editar ${profile.name}`}
                      className="rounded-lg p-1.5"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    {profiles.length > 1 && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(profile)}
                        disabled={submitting}
                        aria-label={`Excluir ${profile.name}`}
                        className="rounded-lg p-1.5"
                        style={{ color: 'var(--ink-muted)' }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              onClick={openCreate}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed px-3 py-2.5 text-sm font-medium transition-colors"
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--ink-primary)',
              }}
            >
              <Plus className="h-4 w-4" />
              Criar novo perfil
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                Nome
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4" style={{ color: 'var(--ink-muted)' }} />
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex.: Eliseu"
                  className="w-full rounded-xl border py-2 pl-9 pr-3 text-sm"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--ink-primary)',
                  }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  Meta instrucional
                </label>
                <select
                  value={cefrTarget}
                  onChange={(e) => setCefrTarget(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-sm"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  {CEFR_OPTIONS.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  Retenção FSRS ({Math.round(desiredRetention * 100)}%)
                </label>
                <input
                  type="range"
                  min={0.8}
                  max={0.96}
                  step={0.01}
                  value={desiredRetention}
                  onChange={(e) => setDesiredRetention(Number(e.target.value))}
                  className="mt-2 w-full accent-current"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  Novos por dia
                </label>
                <input
                  type="number"
                  min={3}
                  max={60}
                  value={dailyNewLimit}
                  onChange={(e) => setDailyNewLimit(Number(e.target.value))}
                  className="w-full rounded-xl border px-3 py-2 text-sm tabular-nums"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--ink-primary)',
                  }}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  Revisões/dia
                </label>
                <input
                  type="number"
                  min={15}
                  max={300}
                  value={dailyReviewLimit}
                  onChange={(e) => setDailyReviewLimit(Number(e.target.value))}
                  className="w-full rounded-xl border px-3 py-2 text-sm tabular-nums"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--ink-primary)',
                  }}
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMode('list')}
                className="rounded-xl border px-3.5 py-2 text-sm font-medium"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--ink-secondary)',
                }}
              >
                Voltar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="btn-tactile rounded-xl px-4 py-2 text-sm font-semibold text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                {submitting ? 'Salvando...' : 'Salvar perfil'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
