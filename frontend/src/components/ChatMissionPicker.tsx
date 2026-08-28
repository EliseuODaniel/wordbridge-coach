import { useEffect, useState } from 'react';

import { learningApi, type CommunicationMission } from '../services/apiLearning';
import Modal from './ui/Modal';

interface ChatMissionPickerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (missionId: string) => Promise<void>;
}

const ChatMissionPicker = ({ isOpen, onClose, onSelect }: ChatMissionPickerProps) => {
  const [missions, setMissions] = useState<CommunicationMission[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const abort = new AbortController();
    setError(null);
    learningApi.listMissions(abort.signal)
      .then((catalog) => setMissions(catalog.missions))
      .catch(() => {
        if (!abort.signal.aborted) setError('Não foi possível carregar as missões.');
      });
    return () => abort.abort();
  }, [isOpen]);

  const start = async (missionId: string) => {
    setStartingId(missionId);
    setError(null);
    try {
      await onSelect(missionId);
      onClose();
    } catch {
      setError('Não foi possível iniciar esta missão.');
    } finally {
      setStartingId(null);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Escolha uma missão comunicativa">
      <p className="mb-4 text-sm leading-6 text-gray-400">
        Cenários curtos dão um objetivo real à conversa. A mediação treina explicar uma mensagem a outra pessoa, não apenas responder perguntas.
      </p>
      {error && <p className="mb-3 rounded-xl border border-red-400/20 bg-red-400/10 p-3 text-sm text-red-100" role="alert">{error}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {missions.map((mission) => (
          <button
            key={mission.id}
            type="button"
            onClick={() => void start(mission.id)}
            disabled={startingId !== null}
            className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-left transition hover:border-primary-400/40 hover:bg-primary-400/[0.08]"
          >
            <span className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-primary-200">
              {mission.mission_type === 'mediation' ? 'Mediação' : 'Interação'} · {mission.cefr_level}
            </span>
            <strong className="mt-1.5 block text-sm text-white">{mission.title}</strong>
            <span className="mt-2 block text-xs leading-5 text-gray-400">{mission.scenario}</span>
            <span className="mt-3 block text-xs font-medium text-gray-300">Consigo: {mission.can_do}</span>
            {startingId === mission.id && <span className="mt-2 block text-xs text-primary-200">Iniciando…</span>}
          </button>
        ))}
      </div>
    </Modal>
  );
};

export default ChatMissionPicker;
