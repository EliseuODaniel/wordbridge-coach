import React from 'react';

import {
  NATIVE_LANGUAGES,
  type TargetLanguageOption,
  type VocabularyGoalOption,
} from './userSelectionConfig';
import Modal from './ui/Modal';

interface UserProfileEditModalProps {
  editLoading: boolean;
  editNativeLanguage: string;
  editTargetLanguage: string;
  editUsername: string;
  editWordGoalRank: number;
  isOpen: boolean;
  targetLanguages: TargetLanguageOption[];
  vocabularyGoals: VocabularyGoalOption[];
  onCancel: () => void;
  onNativeLanguageChange: (value: string) => void;
  onSave: () => Promise<void>;
  onTargetLanguageChange: (value: string) => void;
  onUsernameChange: (value: string) => void;
  onWordGoalRankChange: (value: number) => void;
}

const UserProfileEditModal: React.FC<UserProfileEditModalProps> = ({
  editLoading,
  editNativeLanguage,
  editTargetLanguage,
  editUsername,
  editWordGoalRank,
  isOpen,
  targetLanguages,
  vocabularyGoals,
  onCancel,
  onNativeLanguageChange,
  onSave,
  onTargetLanguageChange,
  onUsernameChange,
  onWordGoalRankChange,
}) => (
  <Modal isOpen={isOpen} onClose={onCancel} title="Editar perfil">
    <div className="space-y-4">
      <div>
        <label htmlFor="edit-profile-name" className="mb-2 block text-sm font-medium text-gray-300">
          Nome do perfil
        </label>
        <input
          id="edit-profile-name"
          type="text"
          value={editUsername}
          onChange={(event) => onUsernameChange(event.target.value)}
          className="input w-full"
          disabled={editLoading}
        />
      </div>

      <div>
        <span className="mb-2 block text-sm font-medium text-gray-300">Idioma de estudo</span>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Idioma de estudo">
          {targetLanguages.map((lang) => (
            <button
              key={lang.code}
              type="button"
              onClick={() => onTargetLanguageChange(lang.code)}
              aria-pressed={editTargetLanguage === lang.code}
              className={`min-h-11 rounded-xl px-3 py-2 text-sm font-semibold transition ${
                editTargetLanguage === lang.code
                  ? 'bg-primary-500 text-white shadow-glow'
                  : 'border border-white/[0.08] bg-white/[0.04] text-gray-300 hover:bg-white/[0.08]'
              }`}
            >
              <span className="mr-1 rounded bg-white/10 px-1.5 py-0.5 text-xs">{lang.flag}</span>
              {lang.name}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label htmlFor="edit-profile-native" className="mb-2 block text-sm font-medium text-gray-300">
          Idioma nativo
        </label>
        <select
          id="edit-profile-native"
          value={editNativeLanguage}
          onChange={(event) => onNativeLanguageChange(event.target.value)}
          className="input w-full"
          disabled={editLoading}
        >
          {NATIVE_LANGUAGES.map((lang) => (
            <option key={lang.code} value={lang.code}>
              {lang.flag} {lang.name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <span className="mb-2 block text-sm font-medium text-gray-300">Meta de vocabulário</span>
        <div className="rounded-2xl border border-white/[0.07] bg-gray-950/35 p-3">
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Meta de vocabulário">
            {vocabularyGoals.map((goal) => (
              <button
                key={goal.rank}
                type="button"
                onClick={() => onWordGoalRankChange(goal.rank)}
                aria-pressed={editWordGoalRank === goal.rank}
                className={`min-h-10 rounded-xl px-2 py-2 text-sm font-semibold transition ${
                  editWordGoalRank === goal.rank
                    ? 'bg-primary-500 text-white shadow-glow'
                    : 'bg-white/[0.04] text-gray-400 hover:bg-white/[0.08]'
                }`}
                disabled={editLoading}
              >
                {goal.label}
              </button>
            ))}
          </div>
          <div className="mt-3 text-center text-xs text-gray-400">
            {vocabularyGoals.find((goal) => goal.rank === editWordGoalRank)?.description}
          </div>
        </div>
      </div>
    </div>

    <div className="mt-6 flex gap-3">
      <button type="button" onClick={onSave} disabled={!editUsername.trim() || editLoading} className="btn btn-primary flex-1">
        {editLoading ? 'Salvando…' : 'Salvar alterações'}
      </button>
      <button type="button" onClick={onCancel} disabled={editLoading} className="btn btn-secondary flex-1">
        Cancelar
      </button>
    </div>
  </Modal>
);

export default UserProfileEditModal;
