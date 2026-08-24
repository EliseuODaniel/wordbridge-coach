/**
 * Painel de configuração de modelos LLM — PT-BR, sobre o Modal da Fase A.
 */
import React, { useEffect, useState } from 'react';

import { getApiErrorMessage } from '../services/apiErrors';
import { llmProfilesApi, type LLMProfile } from '../services/apiLlmProfiles';
import Modal from './ui/Modal';

interface LLMSettingsPanelProps {
  userId?: string;
  isOpen: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

function modelBenefitLabel(profile: LLMProfile): string {
  // Traduz tiers crus para linguagem de benefício legível.
  // Fallback: usa a descrição do backend se existir.
  if (profile.description) return profile.description;
  const parts: string[] = [];
  if (profile.quality_tier) parts.push(`qualidade ${profile.quality_tier}`);
  if (profile.speed_tier) parts.push(`velocidade ${profile.speed_tier}`);
  return parts.join(' · ') || 'Modelo disponível';
}

export const LLMSettingsPanel: React.FC<LLMSettingsPanelProps> = ({ userId, isOpen, onClose, onSaved }) => {
  const [profiles, setProfiles] = useState<LLMProfile[]>([]);
  const [chatModel, setChatModel] = useState<string>('');
  const [teacherModel, setTeacherModel] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const loadData = async () => {
      try {
        setLoading(true);
        setError(null);
        const profilesData = await llmProfilesApi.getProfiles(userId);
        if (cancelled) return;
        setProfiles(profilesData.profiles);
        const prefsData = await llmProfilesApi.getMyPreferences(userId);
        if (cancelled) return;
        setChatModel(prefsData.chat_model_profile);
        setTeacherModel(prefsData.teacher_model_profile);
      } catch (err) {
        if (!cancelled) setError(getApiErrorMessage(err, 'Não foi possível carregar as configurações.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadData();
    return () => { cancelled = true; };
  }, [isOpen, userId]);

  const handleSave = async () => {
    try {
      setSaving(true);
      setError(null);
      setSuccessMessage(null);
      await llmProfilesApi.updateMyPreferences(
        { chat_model_profile: chatModel, teacher_model_profile: teacherModel },
        userId
      );
      setSuccessMessage('Preferências salvas e aplicadas à conexão atual.');
      onSaved?.();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Não foi possível salvar as preferências.'));
    } finally {
      setSaving(false);
    }
  };

  const chatProfiles = profiles.filter((profile) => profile.supported_roles.includes('chat'));
  const teacherProfiles = profiles.filter((profile) => profile.supported_roles.includes('teacher'));

  const handleClose = () => {
    setSuccessMessage(null);
    setError(null);
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="Configurações de modelo">
      {loading ? (
        <div className="flex flex-col items-center py-8" role="status" aria-live="polite">
          <div className="size-8 animate-spin rounded-full border-2 border-white/10 border-t-primary-400" aria-hidden="true" />
          <p className="mt-3 text-sm text-gray-400">Carregando configurações…</p>
        </div>
      ) : (
        <div className="space-y-5">
          {error && (
            <div className="rounded-xl border border-red-400/25 bg-red-400/10 px-4 py-3 text-sm text-red-100" role="alert">
              {error}
            </div>
          )}

          {successMessage && (
            <div className="rounded-xl border border-emerald-400/25 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100" role="status" aria-live="polite">
              {successMessage}
            </div>
          )}

          {profiles.length === 0 && !error ? (
            <p className="py-6 text-center text-sm text-gray-400">Nenhum modelo disponível no momento.</p>
          ) : (
            <>
              <div>
                <label htmlFor="llm-chat-model" className="mb-2 block text-sm font-medium text-gray-300">
                  Modelo de conversa
                  <span className="ml-2 text-xs font-normal text-gray-400">usado nas respostas do chat</span>
                </label>
                <select
                  id="llm-chat-model"
                  value={chatModel}
                  onChange={(e) => setChatModel(e.target.value)}
                  disabled={saving}
                  className="input w-full"
                >
                  {chatProfiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.name}
                    </option>
                  ))}
                </select>
                {profiles.find((p) => p.id === chatModel) && (
                  <div className="mt-1.5 space-y-1 text-xs text-gray-400">
                    <p>{modelBenefitLabel(profiles.find((p) => p.id === chatModel)!)}</p>
                    <p className="text-amber-200/80">Privacidade: {profiles.find((p) => p.id === chatModel)!.privacy_note}</p>
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="llm-teacher-model" className="mb-2 block text-sm font-medium text-gray-300">
                  Modelo de correção
                  <span className="ml-2 text-xs font-normal text-gray-400">usado na análise de gramática</span>
                </label>
                <select
                  id="llm-teacher-model"
                  value={teacherModel}
                  onChange={(e) => setTeacherModel(e.target.value)}
                  disabled={saving}
                  className="input w-full"
                >
                  {teacherProfiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.name}
                    </option>
                  ))}
                </select>
                {profiles.find((p) => p.id === teacherModel) && (
                  <div className="mt-1.5 space-y-1 text-xs text-gray-400">
                    <p>{modelBenefitLabel(profiles.find((p) => p.id === teacherModel)!)}</p>
                    <p className="text-amber-200/80">Privacidade: {profiles.find((p) => p.id === teacherModel)!.privacy_note}</p>
                  </div>
                )}
              </div>

              <div className="surface-soft p-3">
                <p className="text-xs font-semibold text-gray-300">Dica</p>
                <ul className="mt-1.5 list-inside list-disc space-y-1 text-xs leading-5 text-gray-400">
                  <li>O Muse Spark é o padrão validado para conversa e correção.</li>
                  <li>O Ox Alpha é mais rápido, mas aparece apenas na conversa porque não respeitou o contrato estruturado da análise.</li>
                  <li>A troca reconecta o chat; seu histórico permanece intacto.</li>
                </ul>
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 border-t border-white/[0.07] pt-4">
            <button type="button" onClick={handleClose} disabled={saving} className="btn btn-secondary">
              Cancelar
            </button>
            <button type="button" onClick={handleSave} disabled={saving || loading || profiles.length === 0} className="btn btn-primary">
              {saving ? (
                <>
                  <span className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden="true" />
                  Salvando…
                </>
              ) : (
                'Salvar preferências'
              )}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
};
