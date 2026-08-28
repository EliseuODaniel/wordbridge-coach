import React from 'react';

import type { MessageDisplay } from './chatCoachSessionHelpers';
import { audioService } from '../services/audio';
import { strings } from '../content/strings';

interface ChatCoachMessagePaneProps {
  conversationId: string | null;
  messages: MessageDisplay[];
  isStreaming: boolean;
  currentAssistantResponse: string;
  showJumpToLatest: boolean;
  messageListRef: React.RefObject<HTMLDivElement | null>;
  onJumpToLatest: () => void;
  language?: string;
}

const ChatCoachMessagePane: React.FC<ChatCoachMessagePaneProps> = ({
  conversationId,
  messages,
  isStreaming,
  currentAssistantResponse,
  showJumpToLatest,
  messageListRef,
  onJumpToLatest,
  language = 'en',
}) => {
  const [speakingMessageId, setSpeakingMessageId] = React.useState<string | null>(null);
  const [audioError, setAudioError] = React.useState<string | null>(null);
  const [autoListen, setAutoListen] = React.useState(
    () => window.localStorage.getItem('wordbridge-chat-auto-listen') === 'true',
  );
  const lastSeenAssistantRef = React.useRef<string | null>(null);
  const messagesRef = React.useRef(messages);
  messagesRef.current = messages;

  const speakMessage = React.useCallback(async (message: MessageDisplay) => {
    setAudioError(null);
    setSpeakingMessageId(message.id);
    try {
      await audioService.playSentenceAudio(message.content, language);
    } catch {
      setAudioError(strings.session.chat.listenResponseError);
    } finally {
      setSpeakingMessageId(null);
    }
  }, [language]);

  React.useEffect(() => {
    const latestAssistant = [...messagesRef.current].reverse().find((message) => message.role === 'assistant');
    lastSeenAssistantRef.current = latestAssistant?.id ?? null;
    setAudioError(null);
    audioService.stopCurrentAudio();
  }, [conversationId]);

  React.useEffect(() => {
    const latestAssistant = [...messages].reverse().find((message) => message.role === 'assistant');
    if (!latestAssistant || latestAssistant.id === lastSeenAssistantRef.current) return;
    lastSeenAssistantRef.current = latestAssistant.id;
    if (autoListen && !isStreaming) void speakMessage(latestAssistant);
  }, [autoListen, isStreaming, messages, speakMessage]);

  React.useEffect(() => () => audioService.stopCurrentAudio(), []);

  const toggleAutoListen = (enabled: boolean) => {
    setAutoListen(enabled);
    window.localStorage.setItem('wordbridge-chat-auto-listen', String(enabled));
    const latestAssistant = [...messages].reverse().find((message) => message.role === 'assistant');
    lastSeenAssistantRef.current = latestAssistant?.id ?? null;
    if (!enabled) audioService.stopCurrentAudio();
  };

  return (
    <>
      <div className="mx-auto min-h-0 w-full max-w-[50rem] flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-5 min-[1800px]:max-w-[64rem]" ref={messageListRef as React.RefObject<HTMLDivElement>}>
        <div className="flex justify-end">
          <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-xl border border-white/[0.07] bg-gray-900/80 px-3 text-xs text-gray-300">
            <input
              type="checkbox"
              checked={autoListen}
              onChange={(event) => toggleAutoListen(event.target.checked)}
              className="accent-primary-400"
            />
            {strings.session.chat.autoListen}
          </label>
        </div>
        {messages.length === 0 ? (
          <div className="mx-auto flex h-full max-w-md flex-col items-center justify-center py-8 text-center">
            <span className="mb-4 inline-flex size-12 items-center justify-center rounded-2xl bg-violet-400/10 text-violet-200">
              <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M7 18.5 3.5 21v-5.2A8.2 8.2 0 0 1 2 11c0-5 4.5-9 10-9s10 4 10 9-4.5 9-10 9a11 11 0 0 1-5-.5Z" /><path strokeLinecap="round" d="M7.5 10.5h9M7.5 14h5.5" /></svg>
            </span>
            <h2 className="text-lg font-semibold text-white">{strings.session.chat.emptyTitle}</h2>
            <p className="mt-2 text-sm leading-6 text-gray-400">{strings.session.chat.emptyDescription}</p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                data-testid={`chat-message-${msg.role}`}
                className={`max-w-[82%] rounded-2xl px-4 py-2.5 sm:max-w-[72%] ${
                  msg.role === 'user'
                    ? 'rounded-br-md bg-primary-500 text-white shadow-glow'
                    : 'rounded-bl-md border border-white/[0.07] bg-white/[0.045] text-gray-100'
                }`}
              >
                <p className="text-sm whitespace-pre-wrap">{msg.content}</p>
                <div className="mt-1 flex items-center justify-between gap-3 text-[10px] opacity-60">
                  <span>{msg.timestamp.toLocaleTimeString()}</span>
                  {msg.role === 'assistant' && (
                    <button
                      type="button"
                      onClick={() => void speakMessage(msg)}
                      disabled={speakingMessageId !== null}
                      className="rounded-md px-1.5 py-0.5 text-xs hover:bg-white/10 hover:opacity-100"
                      aria-label={strings.session.chat.listenResponseAria}
                    >
                      {speakingMessageId === msg.id ? strings.session.chat.listeningResponse : strings.session.chat.listenResponse}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))
        )}

        {audioError && <p className="text-center text-xs text-amber-200" role="status">{audioError}</p>}

        {isStreaming && currentAssistantResponse && (
          <div className="flex justify-start">
            <div data-testid="chat-message-assistant-stream" className="max-w-[82%] rounded-2xl rounded-bl-md border border-white/[0.07] bg-white/[0.045] px-4 py-2.5 text-gray-100 sm:max-w-[72%]">
              <p className="text-sm whitespace-pre-wrap">
                {currentAssistantResponse}
                <span className="animate-pulse">▊</span>
              </p>
            </div>
          </div>
        )}
      </div>

      {showJumpToLatest && (
        <button
          onClick={onJumpToLatest}
          className="btn btn-primary absolute bottom-24 left-1/2 z-10 min-h-10 -translate-x-1/2 rounded-full px-4 text-xs"
        >
          <span>↓</span>
          <span>Ir para a última mensagem</span>
        </button>
      )}
    </>
  );
};

export default ChatCoachMessagePane;
