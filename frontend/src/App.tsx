import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from './components/AppShell';
import { AssistantDock } from './components/AssistantDock';
import { ProfileModal } from './components/ProfileModal';
import { ProgressView } from './components/ProgressView';
import { ReaderView } from './components/ReaderView';
import { SpeakConverseView } from './components/SpeakConverseView';
import { StudyView, type StudySubMode } from './components/StudyView';
import { TodayView, type IntensityPreset } from './components/TodayView';
import { api } from './services/api';
import {
  applyReduceMotionToDocument,
  applyThemeToDocument,
  loadReduceMotion,
  loadStoredPalette,
  type PaletteId,
} from './theme/palettes';
import type {
  AppView,
  AssistantContextSnapshot,
  Profile,
  ProfileCreateInput,
  ProfileUpdateInput,
  StrandId,
  TodayResponse,
} from './types/contracts';

const DEFAULT_FALLBACK_PROFILE: Profile = {
  id: 'default-profile',
  name: 'Estudante',
  native_lang: 'pt-BR',
  target_lang: 'en',
  cefr_target: 'B1',
  daily_new_limit: 15,
  daily_review_limit: 100,
  desired_retention: 0.9,
  active_mission_id: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const ACTIVE_PROFILE_KEY = 'wb_active_profile_v2';

export function App() {
  const [activeView, setActiveView] = useState<AppView>('today');
  const [palette, setPalette] = useState<PaletteId>(() => loadStoredPalette());
  const [reduceMotion, setReduceMotion] = useState<boolean>(() => loadReduceMotion());

  const [profiles, setProfiles] = useState<Profile[]>([DEFAULT_FALLBACK_PROFILE]);
  const [profilesLoaded, setProfilesLoaded] = useState(false);
  const [activeProfileId, setActiveProfileId] = useState<string>(() => {
    try {
      return window.localStorage.getItem(ACTIVE_PROFILE_KEY) ?? DEFAULT_FALLBACK_PROFILE.id;
    } catch {
      return DEFAULT_FALLBACK_PROFILE.id;
    }
  });
  const [today, setToday] = useState<TodayResponse | null>(null);
  const [todayLoading, setTodayLoading] = useState(true);
  const [firstTryToday, setFirstTryToday] = useState(0);
  const [assistedToday, setAssistedToday] = useState(0);

  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantExpanded, setAssistantExpanded] = useState(false);
  const [assistantDraft, setAssistantDraft] = useState<string | undefined>(undefined);
  const [assistantExtra, setAssistantExtra] = useState<Partial<AssistantContextSnapshot>>({});
  const [selectedReadingId, setSelectedReadingId] = useState<string | null>(null);
  const [studyMode, setStudyMode] = useState<StudySubMode>('adaptive');

  // Sync palette & reduced motion to documentElement
  useEffect(() => {
    applyThemeToDocument(palette);
  }, [palette]);

  useEffect(() => {
    applyReduceMotionToDocument(reduceMotion);
  }, [reduceMotion]);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) ?? profiles[0] ?? DEFAULT_FALLBACK_PROFILE,
    [profiles, activeProfileId],
  );

  // Load profiles on startup (immediate entry, zero profile wall!)
  const refreshProfiles = useCallback(async () => {
    try {
      const list = await api.listProfiles();
      if (list.length > 0) {
        setProfiles(list);
        setActiveProfileId((prev) => {
          const exists = list.some((p) => p.id === prev);
          const next = exists ? prev : list[0].id;
          try {
            window.localStorage.setItem(ACTIVE_PROFILE_KEY, next);
          } catch {
            // ignore storage errors
          }
          return next;
        });
      }
    } catch {
      // Keep fallback profile so UI remains usable offline
    } finally {
      setProfilesLoaded(true);
    }
  }, []);

  const refreshToday = useCallback(async (pid?: string) => {
    setTodayLoading(true);
    try {
      const effectivePid = pid === DEFAULT_FALLBACK_PROFILE.id ? undefined : pid;
      const data = await api.getToday(effectivePid);
      setToday(data);
    } catch {
      setToday(null);
    } finally {
      setTodayLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshProfiles();
  }, [refreshProfiles]);

  useEffect(() => {
    if (!profilesLoaded || !activeProfile?.id) return;
    void refreshToday(activeProfile.id);
  }, [profilesLoaded, activeProfile?.id, refreshToday]);

  const handleSelectProfile = (id: string) => {
    setActiveProfileId(id);
    try {
      window.localStorage.setItem(ACTIVE_PROFILE_KEY, id);
    } catch {
      // ignore storage errors
    }
  };

  const handleCreateProfile = async (input: ProfileCreateInput) => {
    const created = await api.createProfile(input);
    await refreshProfiles();
    handleSelectProfile(created.id);
  };

  const handleUpdateProfile = async (id: string, input: ProfileUpdateInput) => {
    const updated = await api.updateProfile(id, input);
    setProfiles((prev) => prev.map((p) => (p.id === id ? updated : p)));
  };

  const handleDeleteProfile = async (id: string) => {
    await api.deleteProfile(id);
    await refreshProfiles();
  };

  const handleChangeIntensity = async (preset: IntensityPreset) => {
    const limits =
      preset === 'light'
        ? { daily_new_limit: 8, daily_review_limit: 45 }
        : preset === 'intensive'
          ? { daily_new_limit: 25, daily_review_limit: 160 }
          : { daily_new_limit: 15, daily_review_limit: 100 };
    try {
      await handleUpdateProfile(activeProfile.id, limits);
    } catch {
      setProfiles((prev) =>
        prev.map((p) => (p.id === activeProfile.id ? { ...p, ...limits } : p)),
      );
    }
  };

  const openAssistantWithPrompt = (
    prompt: string,
    extra: Partial<AssistantContextSnapshot> = {},
  ) => {
    setAssistantExtra(extra);
    setAssistantDraft(prompt);
    setAssistantOpen(true);
  };

  const assistantContext: AssistantContextSnapshot = useMemo(() => {
    const labels: Record<AppView, string> = {
      today: 'Hoje',
      study: 'Estudar (FSRS-6)',
      reader: 'Ler & Minerar (i+1)',
      speak: 'Falar & Conversar',
      progress: 'Progresso & Currículo',
    };
    return {
      view: activeView,
      label: labels[activeView],
      ...assistantExtra,
    };
  }, [activeView, assistantExtra]);

  return (
    <>
      <AppShell
        activeView={activeView}
        onSelectView={(v) => {
          setActiveView(v);
          setAssistantExtra({});
          setAssistantExpanded(false);
        }}
        activeProfile={activeProfile}
        onOpenProfileModal={() => setProfileModalOpen(true)}
        onOpenAssistant={() => {
          setAssistantOpen((prev) => {
            if (prev) setAssistantExpanded(false);
            return !prev;
          });
        }}
        assistantOpen={assistantOpen}
        assistantExpanded={assistantExpanded}
        assistantPanel={
          <AssistantDock
            open={assistantOpen}
            expanded={assistantExpanded}
            onToggleExpand={() => setAssistantExpanded((v) => !v)}
            onClose={() => {
              setAssistantOpen(false);
              setAssistantExpanded(false);
            }}
            profileId={activeProfile.id}
            context={assistantContext}
            initialDraft={assistantDraft}
            onDraftConsumed={() => setAssistantDraft(undefined)}
            onProposalApplied={() => void refreshToday(activeProfile.id)}
          />
        }
        palette={palette}
        onSelectPalette={setPalette}
        reduceMotion={reduceMotion}
        onToggleReduceMotion={setReduceMotion}
        dueBadge={today?.due_count}
      >
        {activeView === 'today' && (
          <TodayView
            profile={activeProfile}
            today={today}
            loading={todayLoading}
            firstTryToday={firstTryToday}
            assistedToday={assistedToday}
            onStartStudy={() => {
              setStudyMode('adaptive');
              setActiveView('study');
            }}
            onOpenReading={(rid) => {
              if (rid) setSelectedReadingId(rid);
              setActiveView('reader');
            }}
            onOpenSpeak={() => setActiveView('speak')}
            onOpenStrand={(strand: StrandId) => {
              if (strand === 'meaning_input') {
                setActiveView('reader');
              } else if (strand === 'meaning_output') {
                setActiveView('speak');
              } else if (strand === 'fluency') {
                setStudyMode('fluency');
                setActiveView('study');
              } else {
                setStudyMode('adaptive');
                setActiveView('study');
              }
            }}
            onPlacementCompleted={() => {
              void refreshProfiles();
              void refreshToday(activeProfile.id);
            }}
            onChangeIntensity={handleChangeIntensity}
            onAskAssistant={(prompt) => openAssistantWithPrompt(prompt)}
          />
        )}

        {activeView === 'study' && (
          <StudyView
            profileId={activeProfile.id}
            initialMode={studyMode}
            onItemCompleted={({ firstTry }) => {
              if (firstTry) {
                setFirstTryToday((n) => n + 1);
              } else {
                setAssistedToday((n) => n + 1);
              }
              void refreshToday(activeProfile.id);
            }}
            onAskAssistant={(prompt, lemma, sentence) =>
              openAssistantWithPrompt(prompt, { lemma, sentence })
            }
          />
        )}

        {activeView === 'reader' && (
          <ReaderView
            profileId={activeProfile.id}
            initialReadingId={selectedReadingId}
            onAskAssistant={(prompt, readingTitle) =>
              openAssistantWithPrompt(prompt, { readingTitle })
            }
            onMinedCard={() => void refreshToday(activeProfile.id)}
          />
        )}

        {activeView === 'speak' && (
          <SpeakConverseView
            profileId={activeProfile.id}
            onAskAssistant={(prompt, missionTitle) =>
              openAssistantWithPrompt(prompt, { missionTitle })
            }
          />
        )}

        {activeView === 'progress' && <ProgressView profileId={activeProfile.id} />}
      </AppShell>

      <ProfileModal
        open={profileModalOpen}
        profiles={profiles}
        activeProfile={activeProfile}
        onClose={() => setProfileModalOpen(false)}
        onSelect={handleSelectProfile}
        onCreate={handleCreateProfile}
        onUpdate={handleUpdateProfile}
        onDelete={handleDeleteProfile}
      />
    </>
  );
}

export default App;
