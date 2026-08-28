import type React from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { getApiErrorMessage } from '../services/apiErrors';
import { usersApi, type CreateUserRequest, type UpdateUserRequest } from '../services/apiUsers';
import {
  courseCapabilitiesApi,
  type CourseLanguageCapability,
} from '../services/apiCourseCapabilities';
import type { PlacementResponse } from '../services/apiLearning';
import type { Profile, ProfileStats } from './ProfileCard';
import {
  buildTargetLanguageOptions,
  buildVocabularyGoalOptions,
  type TargetLanguageOption,
  type VocabularyGoalOption,
} from './userSelectionConfig';
import type { TrainingMode } from './trainingModes';
import { strings } from '../content/strings';

interface UseUserSelectionResult {
  deleteConfirm: string | null;
  editLoading: boolean;
  editNativeLanguage: string;
  editTargetLanguage: string;
  editUsername: string;
  editWordGoalRank: number;
  editVocabularyGoals: VocabularyGoalOption[];
  errorMessage: string | null;
  editingUser: string | null;
  focusedIndex: number | null;
  loading: boolean;
  profilesLoading: boolean;
  placementUserId: string | null;
  nativeLanguage: string;
  newUsername: string;
  targetLanguage: string;
  targetLanguages: TargetLanguageOption[];
  userToDelete?: Profile;
  users: Profile[];
  wordGoalRank: number;
  vocabularyGoals: VocabularyGoalOption[];
  handleConfirmDelete: (userId: string) => Promise<void>;
  handleCreateUser: (event: React.FormEvent) => Promise<void>;
  handleDeleteProfile: (userId: string) => void;
  handleExportProfile: (userId: string) => Promise<void>;
  handleEditProfile: (userId: string) => void;
  handleKeyDown: (event: React.KeyboardEvent) => void;
  handleSaveEdit: (userId: string) => Promise<void>;
  handleStartLearning: (userId: string, mode: TrainingMode) => void;
  handleOpenPlacement: (userId: string) => void;
  handleClosePlacement: () => void;
  handlePlacementComplete: (placement: PlacementResponse) => void;
  setDeleteConfirm: (userId: string | null) => void;
  setEditNativeLanguage: (value: string) => void;
  setEditTargetLanguage: (value: string) => void;
  setEditUsername: (value: string) => void;
  setEditWordGoalRank: (value: number) => void;
  setNativeLanguage: (value: string) => void;
  setNewUsername: (value: string) => void;
  setTargetLanguage: (value: string) => void;
  setErrorMessage: (value: string | null) => void;
  setWordGoalRank: (value: number) => void;
  handleCancelEdit: () => void;
}

export const reconcileProfileSnapshot = (
  currentProfiles: Profile[],
  snapshot: Profile[],
): Profile[] => {
  const snapshotIds = new Set(snapshot.map((profile) => profile.id));
  return [
    ...snapshot,
    ...currentProfiles.filter((profile) => !snapshotIds.has(profile.id)),
  ];
};

export const useUserSelection = (
  selectedMode: TrainingMode,
  onModeSelect: (mode: TrainingMode) => void,
  onUserSelected: (userId: string) => void,
  preferredUserId: string | null = null
): UseUserSelectionResult => {
  const [users, setUsers] = useState<Profile[]>([]);
  const [newUsername, setNewUsername] = useState('');
  const [targetLanguage, setTargetLanguage] = useState('en');
  const [nativeLanguage, setNativeLanguage] = useState('pt');
  const [wordGoalRank, setWordGoalRank] = useState(100);
  const [loading, setLoading] = useState(false);
  const [profilesLoading, setProfilesLoading] = useState(true);
  const [editingUser, setEditingUser] = useState<string | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editTargetLanguage, setEditTargetLanguage] = useState('en');
  const [editNativeLanguage, setEditNativeLanguage] = useState('pt');
  const [editWordGoalRank, setEditWordGoalRank] = useState(100);
  const [editLoading, setEditLoading] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [placementUserId, setPlacementUserId] = useState<string | null>(null);
  const [courseLanguages, setCourseLanguages] = useState<CourseLanguageCapability[]>([]);
  const prioritizePreferredUser = useCallback((profiles: Profile[]) => {
    if (!preferredUserId) return profiles;
    const preferredIndex = profiles.findIndex((profile) => profile.id === preferredUserId);
    if (preferredIndex <= 0) return profiles;
    return [profiles[preferredIndex], ...profiles.slice(0, preferredIndex), ...profiles.slice(preferredIndex + 1)];
  }, [preferredUserId]);

  const loadUsers = useCallback(async () => {
    setProfilesLoading(true);
    try {
      setErrorMessage(null);
      const [profileSummaries, capabilities] = await Promise.all([
        usersApi.listProfileSummaries(),
        courseCapabilitiesApi.get(),
      ]);
      const availableLanguages = capabilities.languages.filter((language) => language.course_available);
      if (availableLanguages.length === 0) {
        throw new Error('Nenhum curso local está disponível. Execute a carga de conteúdo antes de criar um perfil.');
      }
      setCourseLanguages(capabilities.languages);
      setTargetLanguage((current) => (
        availableLanguages.some((language) => language.code === current)
          ? current
          : availableLanguages[0].code
      ));
      setUsers((currentProfiles) => prioritizePreferredUser(
        reconcileProfileSnapshot(currentProfiles, profileSummaries),
      ));
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Não foi possível carregar os perfis.'));
    } finally {
      setProfilesLoading(false);
    }
  }, [prioritizePreferredUser]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const targetLanguages = useMemo(
    () => buildTargetLanguageOptions(courseLanguages),
    [courseLanguages],
  );
  const vocabularyGoals = useMemo(
    () => buildVocabularyGoalOptions(
      courseLanguages.find((language) => language.code === targetLanguage),
    ),
    [courseLanguages, targetLanguage],
  );
  const editVocabularyGoals = useMemo(
    () => buildVocabularyGoalOptions(
      courseLanguages.find((language) => language.code === editTargetLanguage),
    ),
    [courseLanguages, editTargetLanguage],
  );

  const handleCreateUser = useCallback(async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newUsername.trim() || loading) return;

    setErrorMessage(null);
    setLoading(true);
    try {
      const userData: CreateUserRequest = {
        username: newUsername.trim(),
        language_preference: nativeLanguage,
        target_language: targetLanguage,
        word_goal_rank: wordGoalRank,
      };

      const newUser = await usersApi.createUser(userData);
      const userWithStats = {
        ...newUser,
        stats: { mastered_words: 0, accuracy: 0 } as ProfileStats,
        placement: null,
      };
      setUsers((prev) => [...prev, userWithStats]);
      setNewUsername('');

      setPlacementUserId(newUser.id);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Não foi possível criar o perfil.'));
    } finally {
      setLoading(false);
    }
  }, [loading, nativeLanguage, newUsername, targetLanguage, wordGoalRank]);

  const handleStartLearning = useCallback((userId: string, mode: TrainingMode) => {
    const profile = users.find((entry) => entry.id === userId);
    if (profile && !profile.placement) {
      setPlacementUserId(userId);
      return;
    }
    localStorage.setItem('preferredTrainingMode', mode);
    onModeSelect(mode);
    onUserSelected(userId);
  }, [onModeSelect, onUserSelected, users]);

  const handleOpenPlacement = useCallback((userId: string) => {
    setPlacementUserId(userId);
  }, []);

  const handleClosePlacement = useCallback(() => {
    setPlacementUserId(null);
  }, []);

  const handlePlacementComplete = useCallback((placement: PlacementResponse) => {
    setUsers((current) => current.map((profile) => (
      profile.id === placement.user_id ? { ...profile, placement } : profile
    )));
  }, []);

  const handleEditProfile = useCallback((userId: string) => {
    const user = users.find((entry) => entry.id === userId);
    if (!user) {
      return;
    }

    setEditingUser(userId);
    setEditUsername(user.username);
    setEditTargetLanguage(user.target_language);
    setEditNativeLanguage(user.language_preference);
    setEditWordGoalRank(user.word_goal_rank);
    setErrorMessage(null);
  }, [users]);

  const handleDeleteProfile = useCallback((userId: string) => {
    setDeleteConfirm(userId);
  }, []);

  const handleExportProfile = useCallback(async (userId: string) => {
    try {
      setErrorMessage(null);
      const data = await usersApi.exportUserData(userId);
      const profileName = users.find((profile) => profile.id === userId)?.username ?? 'perfil';
      const safeName = profileName
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase() || 'perfil';
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = `wordbridge-${safeName}-dados.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, strings.profile.exportError));
    }
  }, [users]);

  const handleCancelEdit = useCallback(() => {
    setEditingUser(null);
    setEditUsername('');
    setEditTargetLanguage('en');
    setEditNativeLanguage('pt');
    setEditWordGoalRank(100);
    setEditLoading(false);
  }, []);

  const handleSaveEdit = useCallback(async (userId: string) => {
    if (!editUsername.trim() || editLoading) return;

    setErrorMessage(null);
    setEditLoading(true);
    try {
      const updateData: UpdateUserRequest = {
        username: editUsername.trim(),
        language_preference: editNativeLanguage,
        target_language: editTargetLanguage,
        word_goal_rank: editWordGoalRank,
      };

      const updatedUser = await usersApi.updateUser(userId, updateData);
      setUsers((prev) => prev.map((user) => (
        user.id === userId
          ? {
              ...updatedUser,
              stats: user.stats,
            }
          : user
      )));
      handleCancelEdit();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Não foi possível atualizar o perfil.'));
    } finally {
      setEditLoading(false);
    }
  }, [editLoading, editNativeLanguage, editTargetLanguage, editUsername, editWordGoalRank, handleCancelEdit]);

  const handleConfirmDelete = useCallback(async (userId: string) => {
    try {
      setErrorMessage(null);
      await usersApi.deleteUser(userId);
      setUsers((prev) => prev.filter((user) => user.id !== userId));
      setDeleteConfirm(null);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Não foi possível excluir o perfil.'));
    }
  }, []);

  const handleKeyDown = useCallback((event: React.KeyboardEvent) => {
    if (users.length === 0) return;

    // Não interceptar quando o foco está em campo de formulário
    const target = event.target as HTMLElement | null;
    const isFormField =
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      target?.isContentEditable;
    if (isFormField) return;

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setFocusedIndex((prev) => prev === null ? 0 : Math.min(prev + 1, users.length - 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        setFocusedIndex((prev) => prev === null ? 0 : Math.max(prev - 1, 0));
        break;
      case 'Enter':
        if (focusedIndex !== null && users[focusedIndex]) {
          event.preventDefault();
          handleStartLearning(users[focusedIndex].id, selectedMode);
        }
        break;
      default:
        break;
    }
  }, [focusedIndex, handleStartLearning, selectedMode, users]);

  return {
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
    userToDelete: users.find((user) => user.id === deleteConfirm),
    users,
    wordGoalRank,
    vocabularyGoals,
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
    setNativeLanguage,
    setNewUsername,
    setTargetLanguage,
    setErrorMessage,
    setWordGoalRank,
    handleCancelEdit,
  };
};
