import React from 'react';

import ScoreBar from './ScoreBar';
import InfoTooltip from './InfoTooltip';
import type { ChatConnectionState } from './chatCoachTransportState';
import { strings } from '../content/strings';
import VoiceDictationButton from './VoiceDictationButton';

interface ChatCoachComposerProps {
  barScore: number;
  draftText: string;
  ghostSuggestion: string | null;
  isStreaming: boolean;
  isTurnPending: boolean;
  connectionState: ChatConnectionState;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onDraftChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onSendMessage: () => void;
  onVoiceTranscript: (transcript: string) => void;
}

const ChatCoachComposer: React.FC<ChatCoachComposerProps> = ({
  barScore,
  draftText,
  ghostSuggestion,
  isStreaming,
  isTurnPending,
  connectionState,
  textareaRef,
  onDraftChange,
  onKeyDown,
  onSendMessage,
  onVoiceTranscript,
}) => {
  return (
    <div className="flex-shrink-0 border-t border-white/[0.07] bg-gray-900/90 px-3 py-3 backdrop-blur-xl sm:px-4">
      <div className="mx-auto max-w-[50rem] min-[1800px]:max-w-[64rem]" data-testid="chat-coach-composer">
        <div className="mb-2">
          <ScoreBar score={barScore} size="md" />
        </div>

        <div className="relative">
          <textarea
            ref={textareaRef as React.RefObject<HTMLTextAreaElement>}
            value={draftText}
            onChange={onDraftChange}
            onKeyDown={onKeyDown}
            placeholder={strings.session.chat.composerPlaceholder}
            className="input w-full resize-none pb-11 pr-24 text-sm leading-6"
            rows={2}
            autoFocus
          />

          <button
            onClick={onSendMessage}
            disabled={!draftText.trim() || isStreaming || isTurnPending || connectionState !== 'connected'}
            className="btn btn-primary absolute bottom-2.5 right-2.5 min-h-9 px-4 text-xs"
          >
            {strings.session.chat.sendLabel}
          </button>
        </div>

        {connectionState !== 'connected' && (
          <p className="mt-1.5 text-xs text-amber-200" role="status" aria-live="polite">
            {connectionState === 'connecting' ? strings.session.chat.connecting : strings.session.chat.reconnecting}
          </p>
        )}

        {ghostSuggestion && (
          <div className="mt-1.5 flex items-center gap-2 text-xs text-gray-500" aria-live="polite">
            <span className="truncate">
              Sugestão: <em className="text-gray-400">{ghostSuggestion}</em>
            </span>
            <span className="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-gray-400">Tab</span>
            <span className="shrink-0">para aceitar</span>
          </div>
        )}

        <div className="mt-1.5">
          <VoiceDictationButton
            disabled={isStreaming || isTurnPending}
            onTranscript={onVoiceTranscript}
          />
        </div>

        <div className="mt-1.5 flex justify-end">
          <InfoTooltip label="Atalhos do chat">Enter envia · Shift+Enter cria uma linha · Tab aceita a sugestão fantasma. O microfone usa somente a transcrição local e descarta o áudio.</InfoTooltip>
        </div>
      </div>
    </div>
  );
};

export default ChatCoachComposer;
