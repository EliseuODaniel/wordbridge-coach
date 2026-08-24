/** Drawer de histórico de conversas do Chat Coach. */
import React, { useCallback, useEffect, useState } from 'react';

import { chatApi, type ChatConversationList } from '../services/apiChat';
import { getApiErrorMessage } from '../services/apiErrors';
import Modal from './ui/Modal';
import ConfirmDialog from './ConfirmDialog';
import { strings } from '../content/strings';

interface ChatHistoryDrawerProps {
  userId: string;
  isOpen: boolean;
  currentConversationId: string | null;
  onClose: () => void;
  onSelect: (conversationId: string) => Promise<void>;
  onNewConversation: () => Promise<void>;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch { return iso.slice(0, 16); }
}

const ChatHistoryDrawer: React.FC<ChatHistoryDrawerProps> = ({
  userId,
  isOpen,
  currentConversationId,
  onClose,
  onSelect,
  onNewConversation,
}) => {
  const [conversations, setConversations] = useState<ChatConversationList[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteConv, setConfirmDeleteConv] = useState<ChatConversationList | null>(null);

  const fetchList = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const list = await chatApi.listConversations(userId, signal);
      setConversations(list);
    } catch (err) {
      if (signal?.aborted) return;
      setError(getApiErrorMessage(err, 'Não foi possível carregar o histórico.'));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!isOpen) return;
    const requestAbort = new AbortController();
    void fetchList(requestAbort.signal);
    return () => requestAbort.abort();
  }, [isOpen, fetchList]);

  const handleConfirmDelete = async () => {
    if (!confirmDeleteConv) return;
    const id = confirmDeleteConv.id;
    setConfirmDeleteConv(null);
    setDeletingId(id);
    try {
      await chatApi.deleteConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (id === currentConversationId) {
        await onNewConversation();
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Não foi possível excluir a conversa.'));
    } finally {
      setDeletingId(null);
    }
  };

  const handleSelect = async (conversationId: string) => {
    setError(null);
    try {
      await onSelect(conversationId);
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, strings.session.chat.openError));
    }
  };

  const handleNew = async () => {
    setError(null);
    try {
      await onNewConversation();
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, strings.session.chat.startError));
    }
  };

  return (
    <>
    <Modal isOpen={isOpen && confirmDeleteConv === null} onClose={onClose} title={strings.session.chat.historyTitle}>
      <div className="space-y-4">
        <button type="button" onClick={() => void handleNew()} className="btn btn-primary w-full">
          {strings.common.newConversation}
        </button>

        {loading ? (
          <div className="py-8 text-center text-sm text-gray-400" role="status" aria-live="polite">
            Carregando histórico…
          </div>
        ) : error ? (
          <div className="rounded-xl border border-red-400/25 bg-red-400/10 px-4 py-3 text-sm text-red-100" role="alert">
            {error}
            <button type="button" onClick={() => void fetchList()} className="btn btn-secondary ml-3 min-h-8 px-3 text-xs">
              Tentar novamente
            </button>
          </div>
        ) : conversations.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-400">
            {strings.session.chat.historyEmpty} {strings.session.chat.historyEmptyHint}
          </p>
        ) : (
          <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {conversations.map((conv) => (
              <li
                key={conv.id}
                className={`flex items-center gap-2 rounded-xl border p-3 transition ${
                  conv.id === currentConversationId ? 'border-primary-400/50 bg-primary-500/10' : 'border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.06]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => void handleSelect(conv.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-sm font-medium text-white">{conv.title || 'Conversa'}</p>
                  <p className="text-xs text-gray-400">
                    {formatDate(conv.updated_at)} · {conv.message_count} mensagens
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteConv(conv)}
                  disabled={deletingId === conv.id}
                  className="icon-button shrink-0 rounded-lg hover:border-red-400/30 hover:bg-red-500/10 hover:text-red-300"
                  aria-label={`Excluir conversa ${conv.title || conv.id.slice(0, 8)}`}
                >
                  {deletingId === conv.id ? (
                    <span className="size-3 animate-spin rounded-full border border-current border-t-transparent" aria-hidden="true" />
                  ) : (
                    <svg className="size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

    </Modal>

    <ConfirmDialog
        isOpen={confirmDeleteConv !== null}
        title="Excluir esta conversa?"
        message={`Todo o histórico de "${confirmDeleteConv?.title || 'Conversa'}" será removido permanentemente.`}
        confirmText="Excluir conversa"
        cancelText="Cancelar"
        variant="danger"
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmDeleteConv(null)}
      />
    </>
  );
};

export default ChatHistoryDrawer;
