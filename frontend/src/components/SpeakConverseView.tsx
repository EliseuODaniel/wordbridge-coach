import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  History,
  Mic,
  MicOff,
  Play,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Timer,
  Volume2,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import { analyzeAudioBlob, type AcousticProfile } from '../services/acousticProfile';
import { speakText } from '../services/speech';
import type {
  AssistantMessage,
  AssistantThreadSummary,
  Fluency432Response,
  Fluency432Round,
  HarvestableError,
  MissionItem,
  ShadowingItem,
  SpeechAssessResponse,
  SpeechCapabilities,
} from '../types/contracts';

interface SpeakConverseViewProps {
  profileId: string;
  onAskAssistant: (prompt: string, missionTitle?: string) => void;
}

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

type WindowWithSpeech = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

const OFFLINE_SHADOWING_FALLBACK: ShadowingItem[] = [
  {
    id: 'fallback-sp-1',
    cefr_level: 'A2',
    text_en: "Let's check the schedule before booking the call.",
    translation_pt: 'Vamos verificar a agenda antes de marcar a chamada.',
    connected_speech: {
      linking_cues: ['check ‿ the'],
      weak_forms: ['the'],
      reductions: [],
      ed_pronunciations: [],
      pt_br_watchouts: ['th /ð/ em "the"'],
    },
  },
];

const FLUENCY_TOPICS = [
  'Describe your typical morning routine and priorities.',
  'Explain a recent project or task you completed at work.',
  'Talk about a trip or place you enjoyed visiting.',
  'Describe a problem you solved this week and what you learned.',
];

const FLUENCY_DURATIONS: Record<'compact' | 'classic', [number, number, number]> = {
  compact: [90, 60, 45],
  classic: [240, 180, 120],
};

const FALLBACK_MISSIONS: MissionItem[] = [
  {
    id: 'mission-work-standup',
    slug: 'work-standup',
    title: 'Daily Standup Clarity',
    description: 'Report yesterday’s progress, today’s plan, and blockers concisely.',
    cefr_level: 'A2',
    domain: 'work_standup',
    target_lemmas: ['update', 'blocker', 'review', 'priority'],
    is_custom: false,
    progress: { status: 'in_progress', completed_steps: 1, total_steps: 4, mastery_score: 0.45 },
  },
  {
    id: 'mission-coffee-order',
    slug: 'coffee-order',
    title: 'Ordering at a Café',
    description: 'Ask politely for drinks, customizations, and the receipt.',
    cefr_level: 'A1',
    domain: 'daily_routine',
    target_lemmas: ['order', 'receipt', 'please', 'instead'],
    is_custom: false,
    progress: { status: 'not_started', completed_steps: 0, total_steps: 4, mastery_score: 0 },
  },
];

const blobToBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const str = typeof reader.result === 'string' ? reader.result : '';
      const idx = str.indexOf(',');
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

const formatMmSs = (seconds: number): string => {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
};

export const SpeakConverseView: React.FC<SpeakConverseViewProps> = ({
  profileId,
  onAskAssistant,
}) => {
  const [subTab, setSubTab] = useState<'shadowing' | 'fluency432' | 'missions'>('shadowing');

  // Dynamic Shadowing Lab State
  const [shadowingQueue, setShadowingQueue] = useState<ShadowingItem[]>([]);
  const [shadowingLoading, setShadowingLoading] = useState(true);
  const [phraseIdx, setPhraseIdx] = useState(0);
  const [rate, setRate] = useState<0.75 | 0.9 | 1.0>(1.0);
  const [speechCaps, setSpeechCaps] = useState<SpeechCapabilities | null>(null);
  const [recording, setRecording] = useState(false);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [acoustic, setAcoustic] = useState<AcousticProfile | null>(null);
  const [consentUpload, setConsentUpload] = useState(false);
  const [manualTranscript, setManualTranscript] = useState('');
  const [assessing, setAssessing] = useState(false);
  const [assessment, setAssessment] = useState<SpeechAssessResponse | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // 4-3-2 Fluency Sprint State
  const [fluencyMode, setFluencyMode] = useState<'compact' | 'classic'>('compact');
  const [fluencyTopic, setFluencyTopic] = useState(FLUENCY_TOPICS[0]);
  const [fluencyRoundIdx, setFluencyRoundIdx] = useState<0 | 1 | 2>(0);
  const [fluencyRecording, setFluencyRecording] = useState(false);
  const [fluencySecondsLeft, setFluencySecondsLeft] = useState<number>(FLUENCY_DURATIONS.compact[0]);
  const [fluencyRounds, setFluencyRounds] = useState<Array<Fluency432Round | null>>([null, null, null]);
  const [fluencySaving, setFluencySaving] = useState(false);
  const [fluencySaved, setFluencySaved] = useState<Fluency432Response | null>(null);
  const [fluencyError, setFluencyError] = useState<string | null>(null);
  const fluencyRecorderRef = useRef<MediaRecorder | null>(null);
  const fluencyChunksRef = useRef<Blob[]>([]);
  const fluencyStartedAtRef = useRef<number>(Date.now());

  // Missions & Roleplay State
  const [missions, setMissions] = useState<MissionItem[]>(FALLBACK_MISSIONS);
  const [activeMission, setActiveMission] = useState<MissionItem>(FALLBACK_MISSIONS[0]);
  const [threads, setThreads] = useState<AssistantThreadSummary[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [roleplayMessages, setRoleplayMessages] = useState<AssistantMessage[]>([]);
  const [turnInput, setTurnInput] = useState('');
  const [sendingTurn, setSendingTurn] = useState(false);
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});
  const [autoSpeakCoach, setAutoSpeakCoach] = useState(false);
  const [pttListening, setPttListening] = useState(false);
  const [pttError, setPttError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const [turnHarvestableErrors, setTurnHarvestableErrors] = useState<Record<string, HarvestableError[]>>({});
  const [harvestedKeys, setHarvestedKeys] = useState<Record<string, boolean>>({});
  const [harvestingKey, setHarvestingKey] = useState<string | null>(null);

  const activeQueue = shadowingQueue.length > 0 ? shadowingQueue : OFFLINE_SHADOWING_FALLBACK;
  const phrase = activeQueue[phraseIdx] ?? activeQueue[0];

  // Revoke ObjectURL on unmount or replacement
  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  // Cleanup speech recognition on unmount
  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setShadowingLoading(true);
    api
      .getShadowingQueue(profileId, 8, controller.signal)
      .then((res) => {
        setShadowingQueue(res.items ?? []);
        setPhraseIdx(0);
      })
      .catch(() => setShadowingQueue([]))
      .finally(() => setShadowingLoading(false));

    api
      .getSpeechCapabilities(controller.signal)
      .then((caps) => setSpeechCaps(caps))
      .catch(() => setSpeechCaps(null));
    api
      .listMissions(profileId, controller.signal)
      .then((list) => {
        if (list.length > 0) {
          setMissions(list);
          setActiveMission(list[0]);
        }
      })
      .catch(() => undefined);
    api
      .listAssistantThreads(profileId, controller.signal)
      .then((list) => setThreads(list))
      .catch(() => undefined);
    return () => controller.abort();
  }, [profileId]);

  // 4-3-2 countdown timer
  useEffect(() => {
    if (!fluencyRecording) return;
    const timer = window.setInterval(() => {
      setFluencySecondsLeft((prev) => {
        if (prev <= 1) {
          fluencyRecorderRef.current?.stop();
          setFluencyRecording(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [fluencyRecording]);

  const startRecording = async () => {
    setRecordError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setRecordError('Microfone indisponível neste navegador. Use o campo de transcrição manual abaixo.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        setAudioBlob(blob);
        setAudioUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return URL.createObjectURL(blob);
        });
        try {
          const wordCount = phrase.text_en.trim().split(/\s+/).length;
          const profile = await analyzeAudioBlob(blob, wordCount);
          setAcoustic(profile);
        } catch {
          setAcoustic(null);
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setRecordError('Permissão de microfone negada ou dispositivo não encontrado.');
    }
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
    setRecording(false);
  };

  const handleAssessSpeech = async () => {
    setAssessing(true);
    setRecordError(null);
    try {
      let audioBase64: string | null = null;
      if (consentUpload && audioBlob) {
        audioBase64 = await blobToBase64(audioBlob);
      }
      const res = await api.assessSpeech({
        profile_id: profileId,
        card_id: phrase.card_id ?? null,
        reference_text: phrase.text_en,
        audio_base64: audioBase64,
        audio_mime: audioBlob?.type || 'audio/webm',
        transcript_override: manualTranscript.trim() || null,
      });
      setAssessment(res);
    } catch (err) {
      setRecordError(
        err instanceof Error
          ? err.message
          : 'ASR local indisponível — informe uma transcrição manual para comparar palavras.',
      );
    } finally {
      setAssessing(false);
    }
  };

  // 4-3-2 Fluency Recording Handlers
  const startFluencyRound = async () => {
    setFluencyError(null);
    const targetSecs = FLUENCY_DURATIONS[fluencyMode][fluencyRoundIdx];
    setFluencySecondsLeft(targetSecs);
    fluencyStartedAtRef.current = Date.now();

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setFluencyError('Microfone indisponível neste navegador para gravação WebAudio.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      fluencyChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) fluencyChunksRef.current.push(ev.data);
      };
      const roundIdxCaptured = fluencyRoundIdx;
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const actualSeconds = Math.max(
          1,
          Math.round((Date.now() - fluencyStartedAtRef.current) / 1000),
        );
        const blob = new Blob(fluencyChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        let estimatedWpm = Math.round(110 + roundIdxCaptured * 12);
        let pauseRatio = Math.max(0.08, 0.28 - roundIdxCaptured * 0.05);
        let voicedPct = Math.min(92, 72 + roundIdxCaptured * 5);

        try {
          const approxWords = Math.max(15, Math.round(actualSeconds * 2.1));
          const profile = await analyzeAudioBlob(blob, approxWords);
          if (profile) {
            if (profile.paceWordsPerMinute) estimatedWpm = Math.round(profile.paceWordsPerMinute);
            voicedPct = Math.round(profile.voicedPercentage);
            pauseRatio = Math.max(0, Math.min(1, Number(((100 - voicedPct) / 100).toFixed(2))));
          }
        } catch {
          // keep baseline estimate if WebAudio decoding fails
        }

        const roundData: Fluency432Round = {
          round: (roundIdxCaptured + 1) as 1 | 2 | 3,
          target_seconds: targetSecs,
          actual_seconds: actualSeconds,
          estimated_wpm: estimatedWpm,
          pause_ratio: pauseRatio,
          voiced_pct: voicedPct,
        };

        setFluencyRounds((prev) => {
          const next = [...prev];
          next[roundIdxCaptured] = roundData;
          return next;
        });

        if (roundIdxCaptured < 2) {
          const nextRound = (roundIdxCaptured + 1) as 0 | 1 | 2;
          setFluencyRoundIdx(nextRound);
          setFluencySecondsLeft(FLUENCY_DURATIONS[fluencyMode][nextRound]);
        }
      };

      fluencyRecorderRef.current = recorder;
      recorder.start();
      setFluencyRecording(true);
    } catch {
      setFluencyError('Permissão de microfone negada ou dispositivo não encontrado.');
    }
  };

  const stopFluencyRound = () => {
    fluencyRecorderRef.current?.stop();
    setFluencyRecording(false);
  };

  const resetFluency432 = (nextMode: 'compact' | 'classic' = fluencyMode) => {
    if (fluencyRecording) {
      fluencyRecorderRef.current?.stop();
      setFluencyRecording(false);
    }
    setFluencyMode(nextMode);
    setFluencyRoundIdx(0);
    setFluencySecondsLeft(FLUENCY_DURATIONS[nextMode][0]);
    setFluencyRounds([null, null, null]);
    setFluencySaved(null);
    setFluencyError(null);
  };

  const allFluencyRoundsDone = fluencyRounds.every((r) => r !== null);

  const handleSaveFluency432 = async () => {
    if (!allFluencyRoundsDone || fluencySaving) return;
    setFluencySaving(true);
    setFluencyError(null);
    try {
      const res = await api.recordFluency432({
        profile_id: profileId,
        topic: fluencyTopic,
        mode: fluencyMode,
        rounds: fluencyRounds as Fluency432Round[],
      });
      setFluencySaved(res);
    } catch (err) {
      setFluencyError(err instanceof Error ? err.message : 'Erro ao salvar sessão 4-3-2.');
    } finally {
      setFluencySaving(false);
    }
  };

  // Push-to-Talk Voice Input for Roleplay
  const togglePushToTalk = () => {
    setPttError(null);
    if (pttListening) {
      recognitionRef.current?.stop();
      setPttListening(false);
      return;
    }
    const SpeechRec =
      (window as WindowWithSpeech).SpeechRecognition ??
      (window as WindowWithSpeech).webkitSpeechRecognition;
    if (!SpeechRec) {
      setPttError('Reconhecimento de voz do navegador indisponível. Digite seu turno abaixo.');
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setTurnInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => {
        setPttError('Não foi possível capturar voz agora.');
        setPttListening(false);
      };
      rec.onend = () => setPttListening(false);
      recognitionRef.current = rec;
      rec.start();
      setPttListening(true);
    } catch {
      setPttError('Erro ao iniciar microfone de ditado.');
      setPttListening(false);
    }
  };

  // Track pushed-output target lemmas used by learner across roleplay messages
  const usedLemmas = useMemo(() => {
    const combined = roleplayMessages
      .filter((m) => m.role === 'user')
      .map((m) => m.content.toLowerCase())
      .join(' ');
    const set = new Set<string>();
    for (const lemma of activeMission.target_lemmas) {
      if (combined.includes(lemma.toLowerCase())) {
        set.add(lemma);
      }
    }
    return set;
  }, [roleplayMessages, activeMission]);

  const handleHarvestRoleplayError = async (key: string, errItem: HarvestableError) => {
    setHarvestingKey(key);
    try {
      await api.harvestErrorCard({
        profile_id: profileId,
        wrong_text: errItem.wrong_text,
        natural_text: errItem.natural_text,
        target_lemma: errItem.target_lemma,
        explanation_pt: errItem.explanation_pt,
        l1_category: errItem.l1_category,
      });
      setHarvestedKeys((prev) => ({ ...prev, [key]: true }));
    } finally {
      setHarvestingKey(null);
    }
  };

  const handleSendRoleplayTurn = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = turnInput.trim();
    if (!text || sendingTurn) return;
    setTurnInput('');
    setSendingTurn(true);

    const optimistic: AssistantMessage = {
      id: `rp-user-${Date.now()}`,
      role: 'user',
      content: text,
      created_at: new Date().toISOString(),
    };
    setRoleplayMessages((prev) => [...prev, optimistic]);

    try {
      let tid = activeThreadId;
      if (!tid) {
        const created = await api.createAssistantThread({
          profile_id: profileId,
          title: `Roleplay · ${activeMission.title}`,
          context: { mission_id: activeMission.id, target_lemmas: activeMission.target_lemmas },
        });
        tid = created.id;
        setActiveThreadId(tid);
        setThreads((prev) => [created, ...prev]);
      }
      const res = await api.sendAssistantTurn(tid, {
        content: `[Mission: ${activeMission.title}] ${text}`,
        mode: 'roleplay',
      });
      setRoleplayMessages((prev) => [
        ...prev.filter((m) => m.id !== optimistic.id),
        res.user_message,
        res.assistant_message,
      ]);
      if (res.harvestable_errors && res.harvestable_errors.length > 0) {
        setTurnHarvestableErrors((prev) => ({
          ...prev,
          [res.assistant_message.id]: res.harvestable_errors ?? [],
        }));
      }
      if (autoSpeakCoach && res.assistant_message.content) {
        void speakText(res.assistant_message.content, { rate: 1.0 });
      }
    } catch {
      const reply: AssistantMessage = {
        id: `rp-bot-${Date.now()}`,
        role: 'assistant',
        content: `Great turn! Keep going in **${activeMission.title}**. Try weaving in one of the remaining target words: ${activeMission.target_lemmas
          .filter((l) => !text.toLowerCase().includes(l.toLowerCase()))
          .join(', ') || 'all covered!'}`,
        created_at: new Date().toISOString(),
      };
      setRoleplayMessages((prev) => [...prev, reply]);
    } finally {
      setSendingTurn(false);
    }
  };

  const openThreadFromHistory = async (threadId: string) => {
    try {
      const detail = await api.getAssistantThread(threadId);
      setActiveThreadId(detail.thread.id);
      setRoleplayMessages(detail.messages);
      setHistoryOpen(false);
    } catch {
      setHistoryOpen(false);
    }
  };

  const cs = phrase.connected_speech;
  const hasConnectedSpeech =
    cs &&
    (cs.linking_cues.length > 0 ||
      cs.weak_forms.length > 0 ||
      cs.reductions.length > 0 ||
      cs.ed_pronunciations.length > 0 ||
      cs.pt_br_watchouts.length > 0);

  return (
    <div className="space-y-4">
      {/* 3-Tab Switcher */}
      <div
        className="flex flex-wrap items-center gap-1 rounded-2xl border p-1"
        role="tablist"
        aria-label="Modo de prática oral"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'shadowing'}
          onClick={() => setSubTab('shadowing')}
          className="rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors"
          style={{
            backgroundColor: subTab === 'shadowing' ? 'var(--accent-soft)' : 'transparent',
            color: subTab === 'shadowing' ? 'var(--accent)' : 'var(--ink-muted)',
          }}
        >
          Shadowing & Fala Conectada
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'fluency432'}
          onClick={() => setSubTab('fluency432')}
          className="rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors"
          style={{
            backgroundColor: subTab === 'fluency432' ? 'var(--accent-soft)' : 'transparent',
            color: subTab === 'fluency432' ? 'var(--accent)' : 'var(--ink-muted)',
          }}
        >
          Fluência 4-3-2
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'missions'}
          onClick={() => setSubTab('missions')}
          className="rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors"
          style={{
            backgroundColor: subTab === 'missions' ? 'var(--accent-soft)' : 'transparent',
            color: subTab === 'missions' ? 'var(--accent)' : 'var(--ink-muted)',
          }}
        >
          Missões & Roleplay ({missions.length})
        </button>
      </div>

      {/* Sub-tab 1: Dynamic Shadowing & Connected Speech */}
      {subTab === 'shadowing' && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section
            className="space-y-4 rounded-2xl border p-5"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {shadowingLoading ? (
                  <span className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                    Carregando fila personalizada...
                  </span>
                ) : (
                  activeQueue.map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setPhraseIdx(idx);
                        setAssessment(null);
                        setAcoustic(null);
                      }}
                      className="rounded-lg border px-2.5 py-1 text-xs font-medium"
                      style={{
                        backgroundColor: idx === phraseIdx ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                        borderColor: idx === phraseIdx ? 'var(--accent)' : 'var(--border-subtle)',
                        color: idx === phraseIdx ? 'var(--accent)' : 'var(--ink-muted)',
                      }}
                    >
                      Frase {idx + 1} · {p.cefr_level}
                    </button>
                  ))
                )}
              </div>

              <div className="flex items-center gap-1">
                {([0.75, 0.9, 1.0] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRate(r)}
                    className="rounded-lg border px-2 py-1 text-xs font-medium tabular-nums"
                    style={{
                      backgroundColor: rate === r ? 'var(--accent-soft)' : 'transparent',
                      borderColor: rate === r ? 'var(--accent)' : 'var(--border-subtle)',
                      color: rate === r ? 'var(--accent)' : 'var(--ink-muted)',
                    }}
                  >
                    {r}x
                  </button>
                ))}
              </div>
            </div>

            <div
              className="rounded-2xl border p-5"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <p className="font-reading text-xl leading-relaxed" style={{ color: 'var(--ink-primary)' }}>
                {phrase.text_en}
              </p>
              <p className="mt-2 text-xs italic" style={{ color: 'var(--ink-muted)' }}>
                {phrase.translation_pt}
              </p>

              {/* Connected Speech Visual Pills */}
              {hasConnectedSpeech && (
                <div
                  data-testid="connected-speech-pills"
                  className="mt-4 space-y-2 border-t pt-3 text-xs"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
                    Fala Conectada (Connected Speech)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {cs.linking_cues.map((cue) => (
                      <span
                        key={`link-${cue}`}
                        className="rounded-full border px-2.5 py-0.5 font-medium"
                        style={{
                          backgroundColor: 'var(--info-bg)',
                          borderColor: 'var(--info-border)',
                          color: 'var(--info-ink)',
                        }}
                      >
                        Ligação: {cue}
                      </span>
                    ))}
                    {cs.reductions.map((red) => (
                      <span
                        key={`red-${red.written}`}
                        title={red.note_pt}
                        className="rounded-full border px-2.5 py-0.5 font-medium"
                        style={{
                          backgroundColor: 'var(--accent-soft)',
                          borderColor: 'var(--accent)',
                          color: 'var(--accent)',
                        }}
                      >
                        {red.written} → {red.spoken}
                      </span>
                    ))}
                    {cs.weak_forms.map((wf) => (
                      <span
                        key={`wf-${wf}`}
                        className="rounded-full border px-2.5 py-0.5"
                        style={{
                          backgroundColor: 'var(--bg-card)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--ink-secondary)',
                        }}
                      >
                        Forma fraca: {wf}
                      </span>
                    ))}
                    {cs.ed_pronunciations.map((ed) => (
                      <span
                        key={`ed-${ed}`}
                        className="rounded-full border px-2.5 py-0.5 font-mono text-[11px]"
                        style={{
                          backgroundColor: 'var(--success-bg)',
                          borderColor: 'var(--success-border)',
                          color: 'var(--success-ink)',
                        }}
                      >
                        -ed: {ed}
                      </span>
                    ))}
                    {cs.pt_br_watchouts.map((wo) => (
                      <span
                        key={`wo-${wo}`}
                        className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-medium"
                        style={{
                          backgroundColor: 'var(--amber-bg)',
                          borderColor: 'var(--amber-border)',
                          color: 'var(--amber-ink)',
                        }}
                      >
                        <AlertTriangle className="h-3 w-3" />
                        PT-BR: {wo}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Playback & Recording Controls */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void speakText(phrase.text_en, { rate })}
                className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--ink-primary)',
                }}
              >
                <Volume2 className="h-4 w-4" />
                Ouvir modelo ({rate}x)
              </button>

              {!recording ? (
                <button
                  type="button"
                  onClick={() => void startRecording()}
                  className="btn-tactile inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <Mic className="h-4 w-4" />
                  Gravar minha voz
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-4 py-2.5 text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--amber-bg)',
                    borderColor: 'var(--amber-border)',
                    color: 'var(--amber-ink)',
                  }}
                >
                  <Square className="h-3.5 w-3.5" />
                  Parar gravação
                </button>
              )}

              {audioUrl && (
                <audio controls src={audioUrl} className="h-9 max-w-56" aria-label="Reproduzir sua gravação" />
              )}
            </div>

            {recordError && (
              <div
                className="rounded-xl border px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--amber-bg)',
                  borderColor: 'var(--amber-border)',
                  color: 'var(--amber-ink)',
                }}
              >
                {recordError}
              </div>
            )}

            {/* Explicit Consent ASR Upload (stored=false) + Manual Fallback */}
            <div
              className="space-y-3 rounded-2xl border p-4"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--ink-primary)' }}>
                  <ShieldCheck className="h-4 w-4" style={{ color: 'var(--success-ink)' }} />
                  Clareza Reconhecida (ASR local · stored=false)
                </span>
                <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  {speechCaps?.asr.available ? speechCaps.asr.engine : 'Transcrição manual ativa'}
                </span>
              </div>

              <label className="flex items-start gap-2 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                <input
                  type="checkbox"
                  checked={consentUpload}
                  onChange={(e) => setConsentUpload(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Autorizo enviar esta gravação em memória para o reconhecedor local (o áudio nunca é gravado em disco: <code>stored=false</code>).
                </span>
              </label>

              <input
                type="text"
                value={manualTranscript}
                onChange={(e) => setManualTranscript(e.target.value)}
                placeholder="Opcional: digite o que você falou (fallback quando Whisper local não estiver instalado)"
                className="w-full rounded-xl border px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--ink-primary)',
                }}
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={assessing || (!consentUpload && !manualTranscript.trim())}
                  onClick={() => void handleAssessSpeech()}
                  className="btn-tactile inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <Play className="h-3.5 w-3.5" />
                  {assessing ? 'Avaliando...' : 'Avaliar clareza'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onAskAssistant(
                      `Me dê uma dica TextPA (ritmo, pausas, tonicidade e ligação de palavras) para a frase "${phrase.text_en}". ${
                        assessment ? `WER observado: ${Math.round(assessment.wer * 100)}%.` : ''
                      }`,
                      'Laboratório de Fala',
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--accent)',
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Pedir dica TextPA ao Assistente
                </button>
              </div>
            </div>

            {assessment && (
              <div
                className="space-y-2.5 rounded-2xl border p-4"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
                    Clareza Reconhecida: {Math.round(assessment.pronunciation_score * 100)}%
                  </span>
                  <span className="tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                    WER {Math.round(assessment.wer * 100)}% · CER {Math.round(assessment.cer * 100)}%
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {assessment.word_diffs.map((w, idx) => (
                    <span
                      key={`${w.expected}-${idx}`}
                      className="rounded-lg border px-2 py-1 text-xs font-medium"
                      style={{
                        backgroundColor:
                          w.status === 'ok' ? 'var(--success-bg)' : 'var(--amber-bg)',
                        borderColor:
                          w.status === 'ok' ? 'var(--success-border)' : 'var(--amber-border)',
                        color: w.status === 'ok' ? 'var(--success-ink)' : 'var(--amber-ink)',
                      }}
                    >
                      {w.expected || w.actual}
                    </span>
                  ))}
                </div>

                <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  Aviso honesto: esta leitura compara palavras reconhecidas por ASR (texto), não constitui análise fonética acústica de vogais ou consoantes.
                </p>
              </div>
            )}
          </section>

          {/* Real-time WebAudio Acoustic Profile Panel */}
          <aside
            className="rounded-2xl border p-5"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <h3 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
              Perfil acústico local (WebAudio)
            </h3>
            <p className="mt-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
              Calculado 100% no navegador em memória após gravar.
            </p>

            {acoustic ? (
              <div className="mt-4 space-y-3">
                <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                  <div className="rounded-xl border p-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
                    <div style={{ color: 'var(--ink-muted)' }}>Ritmo</div>
                    <div className="mt-0.5 text-base font-semibold" style={{ color: 'var(--ink-primary)' }}>
                      {acoustic.paceWordsPerMinute ?? '—'} wpm
                    </div>
                  </div>
                  <div className="rounded-xl border p-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
                    <div style={{ color: 'var(--ink-muted)' }}>Voz ativa</div>
                    <div className="mt-0.5 text-base font-semibold" style={{ color: 'var(--ink-primary)' }}>
                      {acoustic.voicedPercentage}%
                    </div>
                  </div>
                  <div className="rounded-xl border p-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
                    <div style={{ color: 'var(--ink-muted)' }}>Pausas</div>
                    <div className="mt-0.5 text-base font-semibold" style={{ color: 'var(--ink-primary)' }}>
                      {acoustic.pauseCount} ({acoustic.longestPauseSeconds}s)
                    </div>
                  </div>
                  <div className="rounded-xl border p-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
                    <div style={{ color: 'var(--ink-muted)' }}>Entonação</div>
                    <div className="mt-0.5 text-base font-semibold" style={{ color: 'var(--ink-primary)' }}>
                      {acoustic.pitchSpanSemitones !== null ? `${acoustic.pitchSpanSemitones} st` : '—'}
                    </div>
                  </div>
                </div>

                <ul className="space-y-1.5 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                  {acoustic.tips.map((tip, idx) => (
                    <li
                      key={idx}
                      className="rounded-xl border px-3 py-2"
                      style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                    >
                      {tip}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div
                className="mt-4 rounded-xl border border-dashed p-4 text-center text-xs"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--ink-muted)' }}
              >
                Grave a frase ao lado para medir ritmo (WPM), pausas, razão de voz e variação de pitch.
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Sub-tab 2: Nation's 4-3-2 Speaking Fluency Sprint */}
      {subTab === 'fluency432' && (
        <section
          data-testid="fluency-432-panel"
          className="space-y-4 rounded-2xl border p-5 sm:p-6"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Timer className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                <h2 className="text-base font-semibold" style={{ color: 'var(--ink-primary)' }}>
                  Técnica 4-3-2 de Fluência Oral (Paul Nation)
                </h2>
              </div>
              <p className="mt-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
                Fale sobre o mesmo tema 3 vezes com tempo decrescente para reduzir hesitações e aumentar o ritmo (WPM).
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => resetFluency432('compact')}
                className="rounded-xl border px-3 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: fluencyMode === 'compact' ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                  borderColor: fluencyMode === 'compact' ? 'var(--accent)' : 'var(--border-subtle)',
                  color: fluencyMode === 'compact' ? 'var(--accent)' : 'var(--ink-secondary)',
                }}
              >
                Compacto (90s → 60s → 45s)
              </button>
              <button
                type="button"
                onClick={() => resetFluency432('classic')}
                className="rounded-xl border px-3 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: fluencyMode === 'classic' ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                  borderColor: fluencyMode === 'classic' ? 'var(--accent)' : 'var(--border-subtle)',
                  color: fluencyMode === 'classic' ? 'var(--accent)' : 'var(--ink-secondary)',
                }}
              >
                Clássico (4m → 3m → 2m)
              </button>
            </div>
          </div>

          {/* Topic Selector */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
              Tema do discurso (mesmo tema nas 3 rodadas)
            </label>
            <select
              aria-label="Selecionar tema da técnica 4-3-2"
              value={fluencyTopic}
              onChange={(e) => setFluencyTopic(e.target.value)}
              disabled={fluencyRecording}
              className="w-full rounded-xl border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--ink-primary)',
              }}
            >
              {FLUENCY_TOPICS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          {/* Active Round Controls */}
          <div
            className="flex flex-col gap-4 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--accent)' }}>
                Rodada {fluencyRoundIdx + 1} de 3 · Meta {formatMmSs(FLUENCY_DURATIONS[fluencyMode][fluencyRoundIdx])}
              </div>
              <div className="mt-1 font-mono text-3xl font-semibold tabular-nums" style={{ color: 'var(--ink-primary)' }}>
                {formatMmSs(fluencySecondsLeft)}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!fluencyRecording ? (
                <button
                  type="button"
                  disabled={allFluencyRoundsDone}
                  onClick={() => void startFluencyRound()}
                  className="btn-tactile inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <Mic className="h-4 w-4" />
                  Gravar Rodada {fluencyRoundIdx + 1}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopFluencyRound}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-4 py-2.5 text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--amber-bg)',
                    borderColor: 'var(--amber-border)',
                    color: 'var(--amber-ink)',
                  }}
                >
                  <Square className="h-3.5 w-3.5" />
                  Concluir Rodada {fluencyRoundIdx + 1}
                </button>
              )}

              <button
                type="button"
                onClick={() => resetFluency432()}
                className="inline-flex items-center gap-1 rounded-xl border px-3 py-2.5 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--ink-secondary)',
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reiniciar
              </button>
            </div>
          </div>

          {fluencyError && (
            <div
              role="alert"
              className="rounded-xl border px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--amber-bg)',
                borderColor: 'var(--amber-border)',
                color: 'var(--amber-ink)',
              }}
            >
              {fluencyError}
            </div>
          )}

          {/* Side-by-Side 3-Round Comparison */}
          <div className="grid gap-3 sm:grid-cols-3">
            {([0, 1, 2] as const).map((idx) => {
              const round = fluencyRounds[idx];
              const isCurrent = idx === fluencyRoundIdx && !allFluencyRoundsDone;
              return (
                <div
                  key={idx}
                  className="rounded-2xl border p-3.5 text-xs tabular-nums"
                  style={{
                    backgroundColor: round ? 'var(--success-bg)' : 'var(--bg-elevated)',
                    borderColor: round
                      ? 'var(--success-border)'
                      : isCurrent
                        ? 'var(--accent)'
                        : 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between font-semibold" style={{ color: 'var(--ink-primary)' }}>
                    <span>Rodada {idx + 1}</span>
                    <span>{formatMmSs(FLUENCY_DURATIONS[fluencyMode][idx])}</span>
                  </div>
                  {round ? (
                    <div className="mt-2.5 space-y-1" style={{ color: 'var(--success-ink)' }}>
                      <div>Ritmo: <strong>{round.estimated_wpm} WPM</strong></div>
                      <div>Pausas: <strong>{Math.round(round.pause_ratio * 100)}%</strong></div>
                      <div>Voz ativa: <strong>{round.voiced_pct}%</strong></div>
                    </div>
                  ) : (
                    <p className="mt-2 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      {isCurrent ? 'Pronta para gravar' : 'Aguardando rodada anterior'}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {/* Save 4-3-2 Run */}
          {allFluencyRoundsDone && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              {fluencySaved ? (
                <div
                  role="status"
                  className="flex-1 rounded-2xl border p-3.5 text-xs"
                  style={{
                    backgroundColor: 'var(--success-bg)',
                    borderColor: 'var(--success-border)',
                    color: 'var(--success-ink)',
                  }}
                >
                  <div className="font-bold">
                    Sessão 4-3-2 registrada · WPM {fluencySaved.wpm_delta_pct >= 0 ? '+' : ''}
                    {Math.round(fluencySaved.wpm_delta_pct)}% · Pausas {fluencySaved.pause_reduction_pct >= 0 ? '-' : '+'}
                    {Math.abs(Math.round(fluencySaved.pause_reduction_pct))}%
                  </div>
                  <p className="mt-1">{fluencySaved.feedback_pt}</p>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={fluencySaving}
                  onClick={() => void handleSaveFluency432()}
                  className="btn-tactile inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <Check className="h-4 w-4" />
                  {fluencySaving ? 'Salvando evolução...' : 'Salvar sessão 4-3-2 no Pilar Fluência'}
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {/* Sub-tab 3: Missions & Voice Roleplay + Error Harvesting */}
      {subTab === 'missions' && (
        <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
          {/* Mission List */}
          <aside className="space-y-2">
            {missions.map((m) => {
              const selected = activeMission.id === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setActiveMission(m);
                    setActiveThreadId(null);
                    setRoleplayMessages([]);
                    setTurnHarvestableErrors({});
                  }}
                  className="w-full rounded-2xl border p-3.5 text-left transition-colors"
                  style={{
                    backgroundColor: selected ? 'var(--accent-soft)' : 'var(--bg-card)',
                    borderColor: selected ? 'var(--accent)' : 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
                      {m.title}
                    </span>
                    <span
                      className="rounded-md px-1.5 py-0.5 text-[10px] font-medium"
                      style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--ink-muted)' }}
                    >
                      {m.cefr_level}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    {m.description}
                  </p>
                </button>
              );
            })}
          </aside>

          {/* Active Roleplay Arena */}
          <section
            className="flex flex-col rounded-2xl border"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div>
                <h3 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
                  {activeMission.title}
                </h3>
                <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                  {activeMission.description}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium" style={{ borderColor: 'var(--border-subtle)', color: 'var(--ink-secondary)' }}>
                  <input
                    type="checkbox"
                    checked={autoSpeakCoach}
                    onChange={(e) => setAutoSpeakCoach(e.target.checked)}
                  />
                  Auto-ouvir Coach
                </label>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  <History className="h-3.5 w-3.5" />
                  Histórico ({threads.length})
                </button>
              </div>
            </div>

            {/* Pushed Output Target Word Chips */}
            <div
              className="flex flex-wrap items-center gap-1.5 border-b px-4 py-2.5 text-xs"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <span className="font-medium" style={{ color: 'var(--ink-muted)' }}>
                Palavras-alvo (FSRS):
              </span>
              {activeMission.target_lemmas.map((lemma) => {
                const used = usedLemmas.has(lemma);
                return (
                  <span
                    key={lemma}
                    className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium"
                    style={{
                      backgroundColor: used ? 'var(--success-bg)' : 'var(--bg-card)',
                      borderColor: used ? 'var(--success-border)' : 'var(--border-subtle)',
                      color: used ? 'var(--success-ink)' : 'var(--ink-primary)',
                    }}
                  >
                    {used && <Check className="h-3 w-3" />}
                    {lemma}
                  </span>
                );
              })}
            </div>

            {/* Messages + Harvestable Errors */}
            <div className="min-h-64 flex-1 space-y-3 overflow-y-auto p-4">
              {roleplayMessages.length === 0 ? (
                <div
                  className="rounded-xl border border-dashed p-4 text-center text-xs"
                  style={{ borderColor: 'var(--border-strong)', color: 'var(--ink-muted)' }}
                >
                  Inicie o diálogo em inglês (digitando ou usando o microfone) tentando incluir as palavras-alvo destacadas acima.
                </div>
              ) : (
                roleplayMessages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const notesOpen = Boolean(expandedNotes[msg.id]);
                  const harvestable = turnHarvestableErrors[msg.id] ?? [];
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className="max-w-[85%] rounded-2xl border px-3.5 py-2.5 text-sm"
                        style={{
                          backgroundColor: isUser ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                          borderColor: isUser ? 'var(--accent)' : 'var(--border-subtle)',
                          color: 'var(--ink-primary)',
                        }}
                      >
                        <p className="leading-relaxed">{msg.content}</p>
                        {!isUser && (
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedNotes((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                              }
                              className="inline-flex items-center gap-1 text-[11px] font-medium"
                              style={{ color: 'var(--ink-muted)' }}
                            >
                              Nota pedagógica pós-turno
                              {notesOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => void speakText(msg.content, { rate: 1.0 })}
                              aria-label="Ouvir resposta do Coach"
                              className="inline-flex items-center gap-1 text-[11px] font-medium"
                              style={{ color: 'var(--accent)' }}
                            >
                              <Volume2 className="h-3 w-3" />
                              Ouvir
                            </button>
                          </div>
                        )}
                        {!isUser && notesOpen && (
                          <p className="mt-1 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                            Tente conectar sua próxima resposta usando os alvos ainda pendentes no topo.
                          </p>
                        )}
                      </div>

                      {/* 1-Click Error Harvesting Cards */}
                      {harvestable.length > 0 && (
                        <div className="mt-2 w-full max-w-[85%] space-y-2">
                          {harvestable.map((errItem, idx) => {
                            const key = `${msg.id}-${idx}`;
                            const done = Boolean(harvestedKeys[key]);
                            return (
                              <div
                                key={key}
                                data-testid="harvestable-error-card"
                                className="rounded-2xl border p-3 text-xs"
                                style={{
                                  backgroundColor: 'var(--amber-bg)',
                                  borderColor: 'var(--amber-border)',
                                  color: 'var(--amber-ink)',
                                }}
                              >
                                <div className="font-semibold">
                                  Ajuste natural detectado ({errItem.l1_category.replace(/_/g, ' ')})
                                </div>
                                <div className="mt-1">
                                  <span className="line-through opacity-80">{errItem.wrong_text}</span>{' '}
                                  → <strong>{errItem.natural_text}</strong>
                                </div>
                                <p className="mt-1 opacity-90">{errItem.explanation_pt}</p>
                                <button
                                  type="button"
                                  disabled={done || harvestingKey === key}
                                  onClick={() => void handleHarvestRoleplayError(key, errItem)}
                                  className="mt-2 inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold"
                                  style={{
                                    backgroundColor: 'var(--bg-card)',
                                    borderColor: 'var(--amber-border)',
                                    color: 'var(--ink-primary)',
                                  }}
                                >
                                  {done ? (
                                    <>
                                      <Check className="h-3.5 w-3.5" />
                                      Card criado no FSRS
                                    </>
                                  ) : (
                                    <>
                                      <Plus className="h-3.5 w-3.5" />
                                      {harvestingKey === key ? 'Criando card...' : 'Transformar em card FSRS'}
                                    </>
                                  )}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {pttError && (
              <div
                className="mx-3 mb-2 rounded-xl border px-3 py-1.5 text-xs"
                style={{
                  backgroundColor: 'var(--amber-bg)',
                  borderColor: 'var(--amber-border)',
                  color: 'var(--amber-ink)',
                }}
              >
                {pttError}
              </div>
            )}

            {/* Voice-Enabled Composer */}
            <form
              onSubmit={handleSendRoleplayTurn}
              className="flex items-center gap-2 border-t p-3"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <button
                type="button"
                onClick={togglePushToTalk}
                aria-label={pttListening ? 'Parar ditado por voz' : 'Falar turno por voz'}
                title="Ditar turno por voz (edite antes de enviar)"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
                style={{
                  backgroundColor: pttListening ? 'var(--amber-bg)' : 'var(--bg-elevated)',
                  borderColor: pttListening ? 'var(--amber-border)' : 'var(--border-subtle)',
                  color: pttListening ? 'var(--amber-ink)' : 'var(--ink-primary)',
                }}
              >
                {pttListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              <input
                type="text"
                value={turnInput}
                onChange={(e) => setTurnInput(e.target.value)}
                placeholder="Escreva ou dite seu turno em inglês..."
                className="min-w-0 flex-1 rounded-xl border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--ink-primary)',
                }}
              />
              <button
                type="submit"
                disabled={!turnInput.trim() || sendingTurn}
                aria-label="Enviar turno"
                className="btn-tactile flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </section>
        </div>
      )}

      {/* Thread History Drawer */}
      {historyOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Histórico de conversas"
          onClick={() => setHistoryOpen(false)}
        >
          <div
            className="flex h-full w-full max-w-sm flex-col border-l p-4 shadow-xl"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
                Histórico de Roleplays
              </h3>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Fechar histórico"
                className="rounded-lg p-1"
                style={{ color: 'var(--ink-muted)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto">
              {threads.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                  Nenhuma conversa salva ainda.
                </p>
              ) : (
                threads.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => void openThreadFromHistory(t.id)}
                    className="w-full rounded-xl border p-3 text-left text-xs"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    <div className="font-semibold">{t.title}</div>
                    <div className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      {t.updated_at}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
