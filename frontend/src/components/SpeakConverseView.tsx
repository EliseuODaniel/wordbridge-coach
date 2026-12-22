import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  History,
  Mic,
  Play,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import { analyzeAudioBlob, type AcousticProfile } from '../services/acousticProfile';
import { speakText } from '../services/speech';
import type {
  AssistantMessage,
  AssistantThreadSummary,
  MissionItem,
  SpeechAssessResponse,
  SpeechCapabilities,
} from '../types/contracts';

interface SpeakConverseViewProps {
  profileId: string;
  onAskAssistant: (prompt: string, missionTitle?: string) => void;
}

const SHADOWING_PHRASES = [
  {
    id: 'sp-1',
    cefr: 'A2',
    en: "Let's check the schedule before booking the call.",
    pt: 'Vamos verificar a agenda antes de marcar a chamada.',
  },
  {
    id: 'sp-2',
    cefr: 'A2',
    en: 'Yesterday we fixed the login bug and deployed the patch.',
    pt: 'Ontem corrigimos o erro de login e publicamos o ajuste.',
  },
  {
    id: 'sp-3',
    cefr: 'B1',
    en: 'Could you clarify the main blocker before our afternoon sync?',
    pt: 'Você poderia esclarecer o principal bloqueio antes da reunião da tarde?',
  },
];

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
  {
    id: 'mission-hotel-checkin',
    slug: 'hotel-checkin',
    title: 'Hotel Check-In',
    description: 'Confirm reservation details, breakfast hours, and room preferences.',
    cefr_level: 'A2',
    domain: 'travel',
    target_lemmas: ['reservation', 'breakfast', 'quiet', 'available'],
    is_custom: false,
    progress: { status: 'not_started', completed_steps: 0, total_steps: 4, mastery_score: 0 },
  },
  {
    id: 'mission-code-review',
    slug: 'code-review',
    title: 'Constructive Code Review',
    description: 'Suggest improvements and ask clarifying questions diplomatically.',
    cefr_level: 'B1',
    domain: 'work_standup',
    target_lemmas: ['consider', 'tradeoff', 'edge', 'clarify'],
    is_custom: false,
    progress: { status: 'not_started', completed_steps: 0, total_steps: 4, mastery_score: 0 },
  },
  {
    id: 'mission-doctor-visit',
    slug: 'doctor-visit',
    title: 'Clinic Appointment',
    description: 'Describe symptoms clearly and confirm dosage instructions.',
    cefr_level: 'A2',
    domain: 'health',
    target_lemmas: ['symptom', 'since', 'prescription', 'follow'],
    is_custom: false,
    progress: { status: 'not_started', completed_steps: 0, total_steps: 4, mastery_score: 0 },
  },
  {
    id: 'mission-reschedule',
    slug: 'reschedule-meeting',
    title: 'Rescheduling a Call',
    description: 'Propose alternative slots across time zones smoothly.',
    cefr_level: 'B1',
    domain: 'work_standup',
    target_lemmas: ['schedule', 'earlier', 'conflict', 'confirm'],
    is_custom: false,
    progress: { status: 'not_started', completed_steps: 0, total_steps: 4, mastery_score: 0 },
  },
  {
    id: 'mission-airport-gate',
    slug: 'airport-gate',
    title: 'Airport Connection Help',
    description: 'Ask about gate changes and tight layover assistance.',
    cefr_level: 'A2',
    domain: 'travel',
    target_lemmas: ['boarding', 'delay', 'connection', 'luggage'],
    is_custom: false,
    progress: { status: 'not_started', completed_steps: 0, total_steps: 4, mastery_score: 0 },
  },
  {
    id: 'mission-weekly-demo',
    slug: 'weekly-demo',
    title: 'Sprint Demo Walkthrough',
    description: 'Walk stakeholders through a shipped feature and gather feedback.',
    cefr_level: 'B1',
    domain: 'work_standup',
    target_lemmas: ['walkthrough', 'impact', 'feedback', 'next'],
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

export const SpeakConverseView: React.FC<SpeakConverseViewProps> = ({
  profileId,
  onAskAssistant,
}) => {
  const [subTab, setSubTab] = useState<'shadowing' | 'missions'>('shadowing');

  // Shadowing Lab State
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

  const phrase = SHADOWING_PHRASES[phraseIdx] ?? SHADOWING_PHRASES[0];

  // Revoke ObjectURL on unmount or replacement
  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  useEffect(() => {
    const controller = new AbortController();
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
          const wordCount = phrase.en.trim().split(/\s+/).length;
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
        reference_text: phrase.en,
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

  return (
    <div className="space-y-4">
      {/* Sub-tab Switcher */}
      <div
        className="inline-flex rounded-2xl border p-1"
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
          className="rounded-xl px-4 py-2 text-xs font-semibold transition-colors"
          style={{
            backgroundColor: subTab === 'shadowing' ? 'var(--accent-soft)' : 'transparent',
            color: subTab === 'shadowing' ? 'var(--accent)' : 'var(--ink-muted)',
          }}
        >
          Laboratório de Fala & Shadowing
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'missions'}
          onClick={() => setSubTab('missions')}
          className="rounded-xl px-4 py-2 text-xs font-semibold transition-colors"
          style={{
            backgroundColor: subTab === 'missions' ? 'var(--accent-soft)' : 'transparent',
            color: subTab === 'missions' ? 'var(--accent)' : 'var(--ink-muted)',
          }}
        >
          Missões & Roleplay ({missions.length})
        </button>
      </div>

      {subTab === 'shadowing' ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          {/* Shadowing Practice Card */}
          <section
            className="space-y-4 rounded-2xl border p-5"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {SHADOWING_PHRASES.map((p, idx) => (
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
                    Frase {idx + 1} · {p.cefr}
                  </button>
                ))}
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
                {phrase.en}
              </p>
              <p className="mt-2 text-xs italic" style={{ color: 'var(--ink-muted)' }}>
                {phrase.pt}
              </p>
            </div>

            {/* Playback & Recording Controls */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void speakText(phrase.en, { rate })}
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
                      `Me dê uma dica TextPA (ritmo, pausas, tonicidade e ligação de palavras) para a frase "${phrase.en}". ${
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

            {/* Word-by-word Clareza Reconhecida Diff */}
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
      ) : (
        /* Sub-tab 2: Missions & Roleplay */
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

            {/* Messages */}
            <div className="min-h-64 flex-1 space-y-3 overflow-y-auto p-4">
              {roleplayMessages.length === 0 ? (
                <div
                  className="rounded-xl border border-dashed p-4 text-center text-xs"
                  style={{ borderColor: 'var(--border-strong)', color: 'var(--ink-muted)' }}
                >
                  Inicie o diálogo em inglês tentando incluir as palavras-alvo destacadas acima.
                </div>
              ) : (
                roleplayMessages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const notesOpen = Boolean(expandedNotes[msg.id]);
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
                          <div className="mt-2 border-t pt-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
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
                            {notesOpen && (
                              <p className="mt-1 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                                Tente conectar sua próxima resposta usando os alvos ainda pendentes no topo.
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Composer */}
            <form
              onSubmit={handleSendRoleplayTurn}
              className="flex items-center gap-2 border-t p-3"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <input
                type="text"
                value={turnInput}
                onChange={(e) => setTurnInput(e.target.value)}
                placeholder="Escreva seu turno em inglês..."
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
                className="btn-tactile flex h-10 w-10 items-center justify-center rounded-xl text-white"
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
