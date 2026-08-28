/** User Selection Component */

import React from 'react';
import ProfileCard from './ProfileCard';
import ConfirmDialog from './ConfirmDialog';
import UserProfileCreateForm from './UserProfileCreateForm';
import UserProfileEditModal from './UserProfileEditModal';
import { useUserSelection } from './useUserSelection';
import AppBrand from './AppBrand';
import ModePicker from './ModePicker';
import type { TrainingMode } from './trainingModes';
import InfoTooltip from './InfoTooltip';
import PlacementModal from './PlacementModal';
import { strings } from '../content/strings';

interface UserSelectionProps {
  onUserSelected: (userId: string) => void;
  onModeSelect: (mode: TrainingMode) => void;
  selectedMode: TrainingMode;
}

const UserSelection: React.FC<UserSelectionProps> = ({ onUserSelected, onModeSelect, selectedMode }) => {
  const lastUserId = (() => { try { return localStorage.getItem('wb-last-user-id'); } catch { return null; } })();
  const {
    deleteConfirm,
    editLoading,
    editNativeLanguage,
    editTargetLanguage,
    editUsername,
    editWordGoalRank,
    editVocabularyGoals,
    errorMessage,
    editingUser,
    focusedIndex,
    loading,
    profilesLoading,
    placementUserId,
    nativeLanguage,
    newUsername,
    targetLanguage,
    targetLanguages,
    userToDelete,
    users,
    wordGoalRank,
    vocabularyGoals,
    handleCancelEdit,
    handleConfirmDelete,
    handleCreateUser,
    handleDeleteProfile,
    handleExportProfile,
    handleEditProfile,
    handleKeyDown,
    handleSaveEdit,
    handleStartLearning,
    handleOpenPlacement,
    handleClosePlacement,
    handlePlacementComplete,
    setDeleteConfirm,
    setEditNativeLanguage,
    setEditTargetLanguage,
    setEditUsername,
    setEditWordGoalRank,
    setErrorMessage,
    setNativeLanguage,
    setNewUsername,
    setTargetLanguage,
    setWordGoalRank,
  } = useUserSelection(selectedMode, onModeSelect, onUserSelected, lastUserId);

  return (
    <main className="app-frame" onKeyDown={handleKeyDown}>
      <div className="page-grid pointer-events-none fixed inset-0" aria-hidden="true" />
      <div
        className="adaptive-frame relative grid min-h-[100dvh] items-start gap-6 py-4 sm:gap-8 sm:py-6 lg:grid-cols-[0.78fr_1.22fr] lg:items-center lg:gap-12 min-[1800px]:gap-16"
        data-testid="profile-selection-layout"
      >
        <section className="pt-1 lg:sticky lg:top-4 lg:py-4 min-[1800px]:py-6">
          <AppBrand compact />
          <h1 className="mt-5 max-w-xl font-display text-4xl font-semibold leading-[1.04] tracking-[-0.045em] text-white lg:mt-6 lg:text-5xl min-[1800px]:text-6xl">
            {strings.profile.heroTitle}
          </h1>
          <p className="mt-2 max-w-lg text-sm leading-6 text-gray-300 sm:text-base">
            {strings.profile.heroDescription}
          </p>

          <div className="mt-4">
            <div className="mb-2.5 flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-gray-200">{strings.profile.chooseMode}</span>
            </div>
            <ModePicker selectedMode={selectedMode} onModeSelect={onModeSelect} />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-gray-400">
            <span className="status-pill">{strings.profile.localBadge}</span>
            <InfoTooltip label="Sobre a experiência local" align="left">
              {strings.profile.localExperienceNotice}
            </InfoTooltip>
          </div>
        </section>

        <section className="surface-panel overflow-hidden" aria-labelledby="profiles-heading" data-testid="profile-selection-panel">
          <div className="border-b border-white/[0.07] px-5 py-4 sm:px-6">
            <div className="flex items-center justify-between gap-4">
              <h2 id="profiles-heading" className="text-2xl font-semibold tracking-[-0.03em] text-white">
                {strings.profile.chooseTitle}
              </h2>
              {users.length > 0 && <span className="status-pill">{users.length} {users.length === 1 ? 'perfil' : 'perfis'}</span>}
            </div>
          </div>

          <div className="p-5 sm:p-6">
            {errorMessage && (
              <div className="mb-5 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-100" role="alert" data-testid="profile-create-error">
                {errorMessage}
              </div>
            )}

            {profilesLoading ? (
              <div className="mb-7 space-y-3" aria-label="Carregando perfis">
                {[0, 1].map((item) => <div key={item} className="h-28 animate-pulse rounded-2xl border border-white/[0.06] bg-white/[0.03]" />)}
              </div>
            ) : users.length > 0 ? (
              <div className="mb-5">
                <p className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-gray-500">Continuar estudando</p>
                <div className="max-h-[clamp(13.75rem,28vh,23rem)] space-y-3 overflow-y-auto pr-1">
                  {users.map((user, index) => (
                    <ProfileCard
                      key={user.id}
                      profile={user}
                      onStart={handleStartLearning}
                      onEdit={handleEditProfile}
                      onDelete={handleDeleteProfile}
                      onExport={handleExportProfile}
                      onPlacement={handleOpenPlacement}
                      isFocused={focusedIndex === index}
                      isLastUsed={lastUserId === user.id}
                      selectedMode={selectedMode}
                    />
                  ))}
                </div>
              </div>
            ) : null}

            <div className={users.length > 0 ? 'border-t border-white/[0.07] pt-5' : ''}>
              <h3 className="mb-4 text-base font-semibold text-white">{strings.profile.newProfile}</h3>
              <UserProfileCreateForm
                loading={loading}
                nativeLanguage={nativeLanguage}
                newUsername={newUsername}
                targetLanguage={targetLanguage}
                targetLanguages={targetLanguages}
                wordGoalRank={wordGoalRank}
                vocabularyGoals={vocabularyGoals}
                onNativeLanguageChange={setNativeLanguage}
                onSubmit={handleCreateUser}
                onTargetLanguageChange={setTargetLanguage}
                onUsernameChange={(value) => {
                  setErrorMessage(null);
                  setNewUsername(value);
                }}
                onWordGoalRankChange={setWordGoalRank}
              />
            </div>

          </div>
        </section>

        <UserProfileEditModal
          editLoading={editLoading}
          editNativeLanguage={editNativeLanguage}
          editTargetLanguage={editTargetLanguage}
          editUsername={editUsername}
          editWordGoalRank={editWordGoalRank}
          isOpen={editingUser !== null}
          targetLanguages={targetLanguages}
          vocabularyGoals={editVocabularyGoals}
          onCancel={handleCancelEdit}
          onNativeLanguageChange={setEditNativeLanguage}
          onSave={() => editingUser ? handleSaveEdit(editingUser) : Promise.resolve()}
          onTargetLanguageChange={setEditTargetLanguage}
          onUsernameChange={setEditUsername}
          onWordGoalRankChange={setEditWordGoalRank}
        />

        <PlacementModal
          isOpen={placementUserId !== null}
          userId={placementUserId}
          onClose={handleClosePlacement}
          onComplete={handlePlacementComplete}
        />

        {deleteConfirm && userToDelete && (
          <ConfirmDialog
            isOpen={!!deleteConfirm}
            title="Excluir este perfil?"
            message={`Todo o progresso local de “${userToDelete.username}” será removido. Esta ação não pode ser desfeita.`}
            confirmText="Excluir perfil"
            cancelText="Cancelar"
            onConfirm={() => handleConfirmDelete(deleteConfirm)}
            onCancel={() => setDeleteConfirm(null)}
            variant="danger"
          />
        )}
      </div>
    </main>
  );
};

export default UserSelection;
