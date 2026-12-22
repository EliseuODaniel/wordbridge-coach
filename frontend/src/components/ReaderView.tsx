import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Pause,
  Play,
  Plus,
  Sparkles,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import { speakText, stopSpeechPlayback } from '../services/speech';
import type {
  ReaderChunk,
  ReadingAnalyzeResponse,
  ReadingListItem,
  ReadingToken,
} from '../types/contracts';

export type UnderlineCodingMode = 'off' | 'subtle' | 'full';

interface ReaderViewProps {
  profileId: string;
  initialReadingId?: string | null;
  initialAnalysis?: ReadingAnalyzeResponse | null;
  onAskAssistant: (prompt: string, readingTitle?: string) => void;
  onMinedCard?: () => void;
}

const UNDERLINE_LABELS: Record<UnderlineCodingMode, string> = {
  off: 'Sem marcação',
  subtle: 'Sutil',
  full: 'Completa',
};

const statusLabel = (status: ReadingToken['status']): string => {
  if (status === 'known') return 'Conhecida (FSRS)';
  if (status === 'learning') return 'Em consolidação';
  return 'Nova para minerar';
};

export const ReaderView: React.FC<ReaderViewProps> = ({
  profileId,
  initialReadingId,
  initialAnalysis,
  onAskAssistant,
  onMinedCard,
}) => {
  const [readings, setReadings] = useState<ReadingListItem[]>([]);
  const [selectedReadingId, setSelectedReadingId] = useState<string | null>(
    initialReadingId ?? initialAnalysis?.reading.id ?? null,
  );
  const [analysis, setAnalysis] = useState<ReadingAnalyzeResponse | null>(
    initialAnalysis ?? null,
  );
  const [cefrFilter, setCefrFilter] = useState<string>('ALL');
  const [underlineMode, setUnderlineMode] = useState<UnderlineCodingMode>('subtle');
  const [selectedToken, setSelectedToken] = useState<ReadingToken | null>(null);
  const [loading, setLoading] = useState<boolean>(!initialAnalysis);
  const [mining, setMining] = useState(false);
  const [minedLemmas, setMinedLemmas] = useState<Record<string, boolean>>({});
  const [mineFeedback, setMineFeedback] = useState<string | null>(null);

  // Import Modal State
  const [importOpen, setImportOpen] = useState(false);
  const [importTitle, setImportTitle] = useState('');
  const [importCefr, setImportCefr] = useState('A2');
  const [importDomain, setImportDomain] = useState('daily_routine');
  const [importBody, setImportBody] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  // Audio-Synced Passage Player State
  const [isPlayingPassage, setIsPlayingPassage] = useState(false);
  const [activeSentenceIdx, setActiveSentenceIdx] = useState<number | null>(null);
  const [playbackRate, setPlaybackRate] = useState<0.75 | 0.9 | 1.0 | 1.15>(1.0);
  const playbackRunRef = useRef<number>(0);

  // Personalized i+1 Story Generator State
  const [generatingStory, setGeneratingStory] = useState(false);
  const [wovenBanner, setWovenBanner] = useState<{
    title: string;
    lemmas: string[];
    rationale?: string;
  } | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    try {
      const list = await api.listReadings({
        profileId,
        cefr: cefrFilter === 'ALL' ? undefined : cefrFilter,
      });
      setReadings(list);
      if (!selectedReadingId && list.length > 0) {
        setSelectedReadingId(list[0].id);
      }
    } catch {
      setReadings([]);
    }
  }, [profileId, cefrFilter, selectedReadingId]);

  useEffect(() => {
    if (initialAnalysis) return;
    void loadList();
  }, [loadList, initialAnalysis]);

  useEffect(() => {
    if (initialAnalysis) {
      setAnalysis(initialAnalysis);
      setLoading(false);
      return;
    }
    if (!selectedReadingId) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setSelectedToken(null);
    setMineFeedback(null);
    api
      .analyzeReading(selectedReadingId, profileId, controller.signal)
      .then((res) => setAnalysis(res))
      .catch(() => setAnalysis(null))
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [selectedReadingId, profileId, initialAnalysis]);

  // Stop passage audio on unmount or reading switch
  const stopPassagePlayback = useCallback(() => {
    playbackRunRef.current += 1;
    stopSpeechPlayback();
    setIsPlayingPassage(false);
  }, []);

  useEffect(() => {
    return () => {
      playbackRunRef.current += 1;
      stopSpeechPlayback();
    };
  }, []);

  useEffect(() => {
    stopPassagePlayback();
    setActiveSentenceIdx(null);
  }, [selectedReadingId, stopPassagePlayback]);

  const playFromSentence = useCallback(
    async (startIndex: number, rateOverride?: 0.75 | 0.9 | 1.0 | 1.15) => {
      if (!analysis || analysis.sentences.length === 0) return;
      const runId = playbackRunRef.current + 1;
      playbackRunRef.current = runId;
      const rate = rateOverride ?? playbackRate;
      setIsPlayingPassage(true);

      for (let i = startIndex; i < analysis.sentences.length; i += 1) {
        if (playbackRunRef.current !== runId) return;
        const sent = analysis.sentences[i];
        setActiveSentenceIdx(sent.index);
        await speakText(sent.text_en, { rate });
        if (playbackRunRef.current !== runId) return;
      }

      if (playbackRunRef.current === runId) {
        setIsPlayingPassage(false);
      }
    },
    [analysis, playbackRate],
  );

  const togglePassagePlay = () => {
    if (isPlayingPassage) {
      stopPassagePlayback();
      return;
    }
    if (!analysis || analysis.sentences.length === 0) return;
    const startPos =
      activeSentenceIdx !== null
        ? Math.max(
            0,
            analysis.sentences.findIndex((s) => s.index === activeSentenceIdx),
          )
        : 0;
    void playFromSentence(startPos);
  };

  const handleGenerateIPlus1 = async () => {
    if (generatingStory) return;
    setGeneratingStory(true);
    setGenerateError(null);
    try {
      const res = await api.generateIPlus1Story({ profile_id: profileId });
      setWovenBanner({
        title: res.reading.title,
        lemmas: res.woven_lemmas ?? [],
        rationale: res.rationale_pt,
      });
      await loadList();
      setSelectedReadingId(res.reading.id);
    } catch (err) {
      setGenerateError(
        err instanceof Error
          ? err.message
          : 'Não foi possível gerar uma história i+1 agora.',
      );
    } finally {
      setGeneratingStory(false);
    }
  };

  // Group tokens by sentence_index for clean sentence-level audio sync & click-to-jump
  const tokensBySentence = useMemo(() => {
    if (!analysis) return new Map<number, ReadingToken[]>();
    const map = new Map<number, ReadingToken[]>();
    for (const token of analysis.tokens) {
      const list = map.get(token.sentence_index) ?? [];
      list.push(token);
      map.set(token.sentence_index, list);
    }
    return map;
  }, [analysis]);

  // Fast lookup for multi-word chunks per sentence
  const chunksBySentence = useMemo(() => {
    const map = new Map<number, ReaderChunk[]>();
    for (const chunk of analysis?.chunks ?? []) {
      const list = map.get(chunk.sentence_index) ?? [];
      list.push(chunk);
      map.set(chunk.sentence_index, list);
    }
    return map;
  }, [analysis?.chunks]);

  const tokenMatchesChunk = useCallback(
    (token: ReadingToken): ReaderChunk | null => {
      const sentChunks = chunksBySentence.get(token.sentence_index);
      if (!sentChunks || sentChunks.length === 0) return null;
      const cleanSurface = token.surface.toLowerCase().replace(/[^a-z0-9'-]/g, '');
      if (!cleanSurface) return null;
      for (const chunk of sentChunks) {
        const words = chunk.phrase.toLowerCase().split(/\s+/);
        if (words.includes(cleanSurface) || words.includes(token.lemma.toLowerCase())) {
          return chunk;
        }
      }
      return null;
    },
    [chunksBySentence],
  );

  const activeSentence = useMemo(() => {
    if (!analysis || !selectedToken) return null;
    return (
      analysis.sentences.find((s) => s.index === selectedToken.sentence_index) ??
      analysis.sentences[0] ??
      null
    );
  }, [analysis, selectedToken]);

  const handleMineToken = async (token: ReadingToken) => {
    if (!analysis || mining) return;
    const sentenceText = activeSentence?.text_en ?? analysis.reading.body.slice(0, 160);
    const matchedChunk = tokenMatchesChunk(token);
    const gloss =
      token.pt_br_gloss ||
      matchedChunk?.pt_br_gloss ||
      analysis.reading.glossary[token.lemma] ||
      'expressão em contexto';

    setMining(true);
    setMineFeedback(null);
    try {
      await api.mineReadingSentence(analysis.reading.id, {
        profile_id: profileId,
        sentence_text: sentenceText,
        target_lemma: token.lemma,
        pt_br_gloss: gloss,
        translation_pt: gloss,
      });
      setMinedLemmas((prev) => ({ ...prev, [token.lemma]: true }));
      setMineFeedback(`"${token.lemma}" minerada e adicionada à fila FSRS-6.`);
      onMinedCard?.();
    } catch (err) {
      setMineFeedback(
        err instanceof Error ? err.message : 'Não foi possível minerar esta frase agora.',
      );
    } finally {
      setMining(false);
    }
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importTitle.trim() || !importBody.trim()) {
      setImportError('Preencha o título e o texto em inglês.');
      return;
    }
    setImporting(true);
    setImportError(null);
    try {
      const created = await api.createReading({
        profile_id: profileId,
        title: importTitle.trim(),
        cefr_level: importCefr,
        domain: importDomain,
        body: importBody.trim(),
      });
      setImportOpen(false);
      setImportTitle('');
      setImportBody('');
      await loadList();
      setSelectedReadingId(created.reading.id);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Erro ao importar texto.');
    } finally {
      setImporting(false);
    }
  };

  const tokenStyle = (
    token: ReadingToken,
    isSelected: boolean,
    isChunkToken: boolean,
  ): React.CSSProperties => {
    if (isSelected) {
      return {
        backgroundColor: 'var(--accent-soft)',
        borderBottom: '2px solid var(--accent)',
        color: 'var(--ink-primary)',
      };
    }
    if (underlineMode === 'off') {
      return {};
    }
    if (token.status === 'unknown') {
      return underlineMode === 'full'
        ? {
            backgroundColor: 'var(--amber-bg)',
            borderBottom: '2px solid var(--amber-border)',
            color: 'var(--ink-primary)',
          }
        : { borderBottom: '2px solid var(--amber-border)' };
    }
    if (token.status === 'learning') {
      return underlineMode === 'full'
        ? {
            backgroundColor: 'var(--info-bg)',
            borderBottom: '2px solid var(--info-border)',
            color: 'var(--ink-primary)',
          }
        : { borderBottom: '2px dotted var(--info-border)' };
    }
    if (isChunkToken) {
      return {
        borderBottom: '1.5px dashed var(--accent)',
      };
    }
    return {};
  };

  const renderInspectorContent = (token: ReadingToken) => {
    const gloss =
      token.pt_br_gloss ||
      analysis?.reading.glossary[token.lemma] ||
      'Toque em ouvir ou pergunte ao Assistente';
    const alreadyMined = Boolean(minedLemmas[token.lemma]);

    return (
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-reading text-lg font-semibold" style={{ color: 'var(--ink-primary)' }}>
                {token.surface}
              </h3>
              {token.cefr_level && (
                <span
                  className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                  style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--ink-muted)' }}
                >
                  {token.cefr_level}
                </span>
              )}
            </div>
            <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
              Lema: <strong>{token.lemma}</strong> · {statusLabel(token.status)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSelectedToken(null)}
            aria-label="Fechar inspetor de palavra"
            className="rounded-lg p-1"
            style={{ color: 'var(--ink-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          className="rounded-xl border p-3 text-sm"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--ink-primary)',
          }}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
            Sentido PT-BR
          </div>
          <div className="mt-0.5 font-medium">{gloss}</div>
        </div>

        {activeSentence && (
          <p className="font-reading text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
            “{activeSentence.text_en}”
          </p>
        )}

        {mineFeedback && (
          <div
            role="status"
            className="rounded-xl border px-3 py-2 text-xs"
            style={{
              backgroundColor: 'var(--success-bg)',
              borderColor: 'var(--success-border)',
              color: 'var(--success-ink)',
            }}
          >
            {mineFeedback}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void speakText(activeSentence?.text_en ?? token.surface)}
            className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--ink-primary)',
            }}
          >
            <Volume2 className="h-3.5 w-3.5" />
            Ouvir frase
          </button>

          <button
            type="button"
            disabled={mining || alreadyMined}
            onClick={() => void handleMineToken(token)}
            className="btn-tactile inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            {alreadyMined ? (
              <>
                <Check className="h-3.5 w-3.5" />
                Minerada no FSRS
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" />
                {mining ? 'Minerando...' : 'Minerar frase para o FSRS'}
              </>
            )}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Compact Reader Toolbar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Selecionar texto para leitura"
            value={selectedReadingId ?? ''}
            onChange={(e) => setSelectedReadingId(e.target.value)}
            className="max-w-52 rounded-xl border px-2.5 py-1.5 text-xs font-medium sm:max-w-xs"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--ink-primary)',
            }}
          >
            {readings.length === 0 && analysis && (
              <option value={analysis.reading.id}>{analysis.reading.title}</option>
            )}
            {readings.map((r) => (
              <option key={r.id} value={r.id}>
                [{r.cefr_level}] {r.title} ({Math.round(r.known_ratio * 100)}%)
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por nível CEFR"
            value={cefrFilter}
            onChange={(e) => setCefrFilter(e.target.value)}
            className="rounded-xl border px-2 py-1.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--ink-primary)',
            }}
          >
            <option value="ALL">Todos níveis</option>
            <option value="A1">A1</option>
            <option value="A2">A2</option>
            <option value="B1">B1</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* 3-State Underline Coding Toggle */}
          <div
            className="inline-flex rounded-xl border p-0.5 text-[11px] font-medium"
            role="radiogroup"
            aria-label="Marcação de vocabulário"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {(['off', 'subtle', 'full'] as UnderlineCodingMode[]).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={underlineMode === m}
                onClick={() => setUnderlineMode(m)}
                className="rounded-lg px-2 py-1 transition-colors"
                style={{
                  backgroundColor: underlineMode === m ? 'var(--bg-card)' : 'transparent',
                  color: underlineMode === m ? 'var(--ink-primary)' : 'var(--ink-muted)',
                }}
              >
                {UNDERLINE_LABELS[m]}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--ink-primary)',
            }}
          >
            <Upload className="h-3.5 w-3.5" />
            Importar texto
          </button>

          <button
            type="button"
            disabled={generatingStory}
            onClick={() => void handleGenerateIPlus1()}
            className="btn-tactile inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold text-white"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Wand2 className="h-3.5 w-3.5" />
            {generatingStory ? 'Gerando história...' : 'Gerar história i+1 (FSRS)'}
          </button>

          <button
            type="button"
            onClick={() =>
              onAskAssistant(
                'Gere um texto curto i+1 (100 a 140 palavras) calibrado para o meu vocabulário atual, com glossário PT-BR.',
                analysis?.reading.title,
              )
            }
            className="inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--accent-soft)',
              borderColor: 'var(--accent)',
              color: 'var(--accent)',
            }}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Assistente
          </button>
        </div>
      </div>

      {/* Personalized i+1 Generated Story Banner */}
      {wovenBanner && (
        <div
          role="status"
          data-testid="generated-story-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-xs"
          style={{
            backgroundColor: 'var(--success-bg)',
            borderColor: 'var(--success-border)',
            color: 'var(--success-ink)',
          }}
        >
          <div className="space-y-1">
            <div className="font-semibold">
              História i+1 gerada: “{wovenBanner.title}”
            </div>
            {wovenBanner.lemmas.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span>Palavras FSRS tecidas:</span>
                {wovenBanner.lemmas.map((lemma) => (
                  <span
                    key={lemma}
                    className="rounded-full border px-2 py-0.5 font-semibold"
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--success-border)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    {lemma}
                  </span>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setWovenBanner(null)}
            aria-label="Dispensar aviso de história gerada"
            className="rounded-lg p-1"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {generateError && (
        <div
          role="alert"
          className="rounded-2xl border px-4 py-2.5 text-xs"
          style={{
            backgroundColor: 'var(--amber-bg)',
            borderColor: 'var(--amber-border)',
            color: 'var(--amber-ink)',
          }}
        >
          {generateError}
        </div>
      )}

      {/* Main Reading Layout: max-w-[66ch] Literata Column + Desktop Side Inspector */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <article
          className="rounded-2xl border p-5 sm:p-8"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {loading ? (
            <p className="text-sm" style={{ color: 'var(--ink-muted)' }}>
              Analisando cobertura i+1 do texto...
            </p>
          ) : !analysis ? (
            <div className="py-6 text-center">
              <BookOpen className="mx-auto h-7 w-7" style={{ color: 'var(--ink-muted)' }} />
              <p className="mt-2 text-sm" style={{ color: 'var(--ink-muted)' }}>
                Nenhum texto selecionado. Importe um texto ou peça ao Assistente.
              </p>
            </div>
          ) : (
            <div className="mx-auto max-w-[66ch]">
              <header className="mb-5 border-b pb-4" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className="rounded-full px-2.5 py-0.5 font-semibold tabular-nums"
                    style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success-ink)' }}
                  >
                    {Math.round(analysis.known_ratio * 100)}% conhecido (i+1)
                  </span>
                  <span
                    className="rounded-full px-2 py-0.5 font-medium"
                    style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--ink-muted)' }}
                  >
                    {analysis.reading.cefr_level} · {analysis.reading.word_count} palavras
                  </span>
                </div>
                <h2
                  className="font-reading text-2xl font-medium tracking-tight"
                  style={{ color: 'var(--ink-primary)' }}
                >
                  {analysis.reading.title}
                </h2>
              </header>

              {/* Audio-Synced Passage Player Bar */}
              {analysis.sentences.length > 0 && (
                <div
                  data-testid="reader-audio-player"
                  className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={togglePassagePlay}
                      className="btn-tactile inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-white"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      {isPlayingPassage ? (
                        <>
                          <Pause className="h-3.5 w-3.5" />
                          Pausar leitura
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" />
                          Ouvir texto sincronizado
                        </>
                      )}
                    </button>
                    <span className="tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                      {activeSentenceIdx !== null
                        ? `Frase ${analysis.sentences.findIndex((s) => s.index === activeSentenceIdx) + 1} de ${analysis.sentences.length}`
                        : `${analysis.sentences.length} frases · clique em ▶ para pular`}
                    </span>
                  </div>

                  <div className="flex items-center gap-1" role="radiogroup" aria-label="Velocidade da leitura">
                    {([0.75, 0.9, 1.0, 1.15] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        role="radio"
                        aria-checked={playbackRate === r}
                        onClick={() => {
                          setPlaybackRate(r);
                          if (isPlayingPassage && activeSentenceIdx !== null) {
                            const pos = Math.max(
                              0,
                              analysis.sentences.findIndex((s) => s.index === activeSentenceIdx),
                            );
                            void playFromSentence(pos, r);
                          }
                        }}
                        className="rounded-lg border px-2 py-0.5 text-[11px] font-medium tabular-nums"
                        style={{
                          backgroundColor: playbackRate === r ? 'var(--accent-soft)' : 'transparent',
                          borderColor: playbackRate === r ? 'var(--accent)' : 'var(--border-subtle)',
                          color: playbackRate === r ? 'var(--accent)' : 'var(--ink-muted)',
                        }}
                      >
                        {r}x
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Interactive Sentence-Grouped Tokenized Reading Stream */}
              <div
                className="font-reading space-y-2.5 text-lg leading-[1.85] sm:text-[19px]"
                style={{ color: 'var(--ink-primary)' }}
              >
                {analysis.sentences.length > 0
                  ? analysis.sentences.map((sent, sentPos) => {
                      const sentTokens = tokensBySentence.get(sent.index) ?? [];
                      const isActiveSent = activeSentenceIdx === sent.index;
                      return (
                        <div
                          key={sent.index}
                          data-active-sentence={isActiveSent ? 'true' : 'false'}
                          className="group rounded-xl px-2 py-1 transition-colors"
                          style={{
                            backgroundColor: isActiveSent ? 'var(--accent-soft)' : 'transparent',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => void playFromSentence(sentPos)}
                            aria-label={`Ouvir frase ${sentPos + 1}`}
                            title="Ouvir a partir desta frase"
                            className="mr-1.5 inline-flex h-6 w-6 items-center justify-center rounded-lg border align-middle text-[11px] opacity-70 transition-opacity hover:opacity-100"
                            style={{
                              backgroundColor: 'var(--bg-elevated)',
                              borderColor: 'var(--border-subtle)',
                              color: isActiveSent ? 'var(--accent)' : 'var(--ink-muted)',
                            }}
                          >
                            <Volume2 className="h-3 w-3" />
                          </button>
                          {sentTokens.length > 0
                            ? sentTokens.map((token, idx) => {
                                const isSelected =
                                  selectedToken?.surface === token.surface &&
                                  selectedToken?.sentence_index === token.sentence_index;
                                const chunkHit = tokenMatchesChunk(token);
                                return (
                                  <React.Fragment key={`${sent.index}-${token.lemma}-${idx}`}>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedToken(token);
                                        setMineFeedback(null);
                                      }}
                                      title={chunkHit ? `Expressão: ${chunkHit.phrase} (${chunkHit.pt_br_gloss})` : undefined}
                                      className="inline rounded px-0.5 text-left transition-colors"
                                      style={tokenStyle(token, isSelected, Boolean(chunkHit))}
                                    >
                                      {token.surface}
                                    </button>{' '}
                                  </React.Fragment>
                                );
                              })
                            : sent.text_en}
                        </div>
                      );
                    })
                  : analysis.tokens.map((token, idx) => {
                      const isSelected =
                        selectedToken?.surface === token.surface &&
                        selectedToken?.sentence_index === token.sentence_index;
                      const chunkHit = tokenMatchesChunk(token);
                      return (
                        <React.Fragment key={`${token.lemma}-${idx}`}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedToken(token);
                              setMineFeedback(null);
                            }}
                            className="inline rounded px-0.5 text-left transition-colors"
                            style={tokenStyle(token, isSelected, Boolean(chunkHit))}
                          >
                            {token.surface}
                          </button>{' '}
                        </React.Fragment>
                      );
                    })}
              </div>

              {/* Detected Multi-Word Collocations / Chunks Strip */}
              {analysis.chunks && analysis.chunks.length > 0 && (
                <div
                  className="mt-5 border-t pt-4"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="mb-2 text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                    Blocos & Collocations detectados ({analysis.chunks.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {analysis.chunks.map((chunk, idx) => (
                      <button
                        key={`${chunk.lemma_key}-${idx}`}
                        type="button"
                        onClick={() => void speakText(chunk.phrase, { rate: playbackRate })}
                        className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--accent)',
                          color: 'var(--ink-primary)',
                        }}
                      >
                        <span className="font-semibold">{chunk.phrase}</span>
                        <span style={{ color: 'var(--ink-muted)' }}>· {chunk.pt_br_gloss}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </article>

        {/* Desktop Side Inspector */}
        <aside className="hidden lg:block">
          <div
            className="sticky top-20 rounded-2xl border p-4"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {selectedToken ? (
              renderInspectorContent(selectedToken)
            ) : (
              <div className="space-y-2 py-4 text-center">
                <p className="text-sm font-medium" style={{ color: 'var(--ink-primary)' }}>
                  Toque em qualquer palavra
                </p>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                  Veja o sentido em PT-BR, ouça a frase e minere com 1 clique para sua fila FSRS-6.
                </p>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Mobile Peek Bottom Sheet (max-h-[45vh] anchored above bottom-14) */}
      {selectedToken && (
        <div
          data-testid="reader-mobile-peek-sheet"
          role="dialog"
          aria-label={`Detalhes da palavra ${selectedToken.surface}`}
          className="fixed inset-x-3 bottom-14 z-40 max-h-[45vh] overflow-y-auto rounded-2xl border p-4 shadow-2xl lg:hidden"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-strong)',
          }}
        >
          {renderInspectorContent(selectedToken)}
        </div>
      )}

      {/* Import Reading Modal */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Importar texto em inglês"
          onClick={() => setImportOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border p-5 shadow-xl"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold" style={{ color: 'var(--ink-primary)' }}>
                Importar texto para leitura i+1
              </h3>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                aria-label="Fechar importação"
                className="rounded-lg p-1"
                style={{ color: 'var(--ink-muted)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {importError && (
              <div
                className="mb-3 rounded-xl border px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--amber-bg)',
                  borderColor: 'var(--amber-border)',
                  color: 'var(--amber-ink)',
                }}
              >
                {importError}
              </div>
            )}

            <form onSubmit={handleImportSubmit} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  Título
                </label>
                <input
                  type="text"
                  value={importTitle}
                  onChange={(e) => setImportTitle(e.target.value)}
                  placeholder="Ex.: Standup Notes"
                  className="w-full rounded-xl border px-3 py-2 text-sm"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--ink-primary)',
                  }}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                    Nível estimado
                  </label>
                  <select
                    value={importCefr}
                    onChange={(e) => setImportCefr(e.target.value)}
                    className="w-full rounded-xl border px-3 py-2 text-sm"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    <option value="A1">A1</option>
                    <option value="A2">A2</option>
                    <option value="B1">B1</option>
                    <option value="B2">B2</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                    Domínio
                  </label>
                  <input
                    type="text"
                    value={importDomain}
                    onChange={(e) => setImportDomain(e.target.value)}
                    className="w-full rounded-xl border px-3 py-2 text-sm"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  Texto em inglês
                </label>
                <textarea
                  rows={5}
                  value={importBody}
                  onChange={(e) => setImportBody(e.target.value)}
                  placeholder="Cole um parágrafo ou diálogo em inglês..."
                  className="w-full rounded-xl border px-3 py-2 text-sm"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--ink-primary)',
                  }}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="rounded-xl border px-3.5 py-2 text-xs font-medium"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--ink-secondary)' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={importing}
                  className="btn-tactile rounded-xl px-4 py-2 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  {importing ? 'Importando...' : 'Salvar e analisar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
