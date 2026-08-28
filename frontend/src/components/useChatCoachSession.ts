import type React from 'react';
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';

import {
  chatApi,
  type AssistantDoneEvent,
  type AssistantStreamTokenEvent,
  type ChatConversation,
  type DraftFeedbackEvent,
  type ErrorEvent,
  type TeacherAnalysisEvent,
  type UserMessageAcceptedEvent,
} from '../services/apiChat';
import type ChatWS from '../services/chatWs';
import {
  buildChatFeedbackSnapshot,
  buildChatFeedbackState,
  clearChatGhostSuggestion,
  initialChatFeedbackState,
  type ChatFeedbackSnapshot,
} from './chatCoachSessionFeedback';
import {
  buildMessageDisplay,
  isNearBottom,
  mapConversationMessages,
  scrollElementToBottom,
  type MessageDisplay,
} from './chatCoachSessionHelpers';
import { bootstrapChatSession, createChatSessionWs } from './chatCoachSessionTransport';
import { strings } from '../content/strings';

interface Correction {
  mistake: string;
  fix: string;
  why: string;
}

export interface TeacherAnalysis {
  rewrite: string | null;
  corrections: Correction[];
  teacher_summary: string;
  strengths: string[];
  focus_areas: string[];
  next_practice: string[];
  reflection_question: string | null;
  encouragement: string | null;
}

export type ChatConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

interface ChatTransportState {
  connectionState: ChatConnectionState;
  isTurnPending: boolean;
  sessionError: string | null;
}

type ChatTransportAction =
  | { type: 'transition' }
  | { type: 'connected' }
  | { type: 'reconnecting' }
  | { type: 'sendAccepted' }
  | { type: 'turnComplete' }
  | { type: 'failure'; message: string; disconnected?: boolean };

const initialChatTransportState: ChatTransportState = {
  connectionState: 'connecting',
  isTurnPending: false,
  sessionError: null,
};

function chatTransportReducer(
  state: ChatTransportState,
  action: ChatTransportAction
): ChatTransportState {
  switch (action.type) {
    case 'transition':
      return initialChatTransportState;
    case 'connected':
      return { ...state, connectionState: 'connected', sessionError: null };
    case 'reconnecting':
      return { ...state, connectionState: 'reconnecting', isTurnPending: false };
    case 'sendAccepted':
      return { ...state, isTurnPending: true, sessionError: null };
    case 'turnComplete':
      return { ...state, isTurnPending: false };
    case 'failure':
      return {
        ...state,
        connectionState: action.disconnected ? 'disconnected' : state.connectionState,
        isTurnPending: false,
        sessionError: action.message,
      };
  }
}

interface UseChatCoachSessionResult {
  barScore: number;
  currentAssistantResponse: string;
  draftText: string;
  ghostSuggestion: string | null;
  intent: string | null;
  isLoading: boolean;
  isSettingsOpen: boolean;
  isHistoryOpen: boolean;
  isTurnPending: boolean;
  isStreaming: boolean;
  connectionState: ChatConnectionState;
  sessionError: string | null;
  issues: ReturnType<typeof buildChatFeedbackSnapshot>['issues'];
  messageListRef: React.RefObject<HTMLDivElement | null>;
  messages: MessageDisplay[];
  microTip: string | null;
  selfCheckPrompt: string | null;
  encouragement: string | null;
  rewrite: string | null;
  showJumpToLatest: boolean;
  suggestedNextWords: string[];
  lessonFrame: Record<string, unknown> | null;
  studentProfile: Record<string, unknown> | null;
  teacherAnalysis: TeacherAnalysis | null;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  title: string;
  conversationId: string | null;
  topic: string | null;
  closeSettings: () => void;
  handleDraftChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => void;
  handleExitClick: () => void;
  handleJumpToLatest: () => void;
  handleKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  handleSendMessage: () => void;
  handleTranscribedDraft: (transcript: string) => void;
  openSettings: () => void;
  openHistory: () => void;
  closeHistory: () => void;
  handleSwitchConversation: (conversationId: string) => Promise<void>;
  handleNewConversation: () => Promise<void>;
  handleStartMission: (missionId: string) => Promise<void>;
  handleRetryConnection: () => void;
}

export const useChatCoachSession = (
  userId: string,
  onExit: () => void
): UseChatCoachSessionResult => {
  const [conversation, setConversation] = useState<ChatConversation | null>(null);
  const [messages, setMessages] = useState<MessageDisplay[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [draftText, setDraftText] = useState('');
  const [feedbackState, setFeedbackState] = useState(initialChatFeedbackState);
  const [teacherAnalysis, setTeacherAnalysis] = useState<TeacherAnalysis | null>(null);
  const [isShowingLastFeedback, setIsShowingLastFeedback] = useState(false);
  const lastFeedbackRef = useRef<ChatFeedbackSnapshot | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [currentAssistantResponse, setCurrentAssistantResponse] = useState('');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [transportState, dispatchTransport] = useReducer(
    chatTransportReducer,
    initialChatTransportState
  );
  const { connectionState, isTurnPending, sessionError } = transportState;
  const chatWsRef = useRef<ChatWS | null>(null);
  const activeConversationIdRef = useRef<string | null>(null);
  const conversationEpochRef = useRef(0);
  const mountedRef = useRef(false);
  const turnPendingRef = useRef(false);
  const conversationRequestAbortRef = useRef<AbortController | null>(null);
  const pendingOutboundRef = useRef<{
    clientMessageId: string;
    content: string;
    feedback: ChatFeedbackSnapshot;
  } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messageListRef = useRef<HTMLDivElement>(null);
  const pinnedToBottomRef = useRef(true);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const draftFeedbackTimeoutRef = useRef<number | null>(null);
  const autocompleteTimeoutRef = useRef<number | null>(null);

  const {
    barScore,
    issues,
    ghostSuggestion,
    microTip,
    selfCheckPrompt,
    encouragement,
    suggestedNextWords,
    topic,
    intent,
    rewrite,
  } = feedbackState;

  const clearDraftFeedbackTimeout = useCallback(() => {
    if (draftFeedbackTimeoutRef.current) {
      window.clearTimeout(draftFeedbackTimeoutRef.current);
      draftFeedbackTimeoutRef.current = null;
    }
  }, []);

  const clearAutocompleteTimeout = useCallback(() => {
    if (autocompleteTimeoutRef.current) {
      window.clearTimeout(autocompleteTimeoutRef.current);
      autocompleteTimeoutRef.current = null;
    }
  }, []);

  const disconnectChatWs = useCallback(() => {
    if (chatWsRef.current) {
      chatWsRef.current.disconnect();
      chatWsRef.current = null;
    }
  }, []);

  const focusTextarea = useCallback(() => {
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }, []);

  const appendMessage = useCallback((role: MessageDisplay['role'], content: string) => {
    setMessages((prev) => [...prev, buildMessageDisplay(role, content)]);
  }, []);

  const clearComposerState = useCallback(() => {
    setDraftText('');
    setFeedbackState((prev) => clearChatGhostSuggestion(prev));
  }, []);

  const clearLastFeedbackSnapshot = useCallback(() => {
    setIsShowingLastFeedback(false);
    lastFeedbackRef.current = null;
  }, []);

  const scrollToBottom = useCallback(() => {
    scrollElementToBottom(messageListRef.current);
  }, []);

  useLayoutEffect(() => {
    if (pinnedToBottomRef.current) {
      scrollToBottom();
    }
  }, [messages.length, currentAssistantResponse, isStreaming, scrollToBottom]);

  useEffect(() => {
    const messageList = messageListRef.current;
    if (!messageList) return;

    const handleScroll = () => {
      const nearBottom = isNearBottom(messageList, 120);
      pinnedToBottomRef.current = nearBottom;
      setShowJumpToLatest(!nearBottom);
    };

    messageList.addEventListener('scroll', handleScroll);
    return () => messageList.removeEventListener('scroll', handleScroll);
  }, []);

  const handleJumpToLatest = useCallback(() => {
    pinnedToBottomRef.current = true;
    setShowJumpToLatest(false);
    scrollToBottom();
  }, [scrollToBottom]);

  const handleDraftFeedback = useCallback((event: DraftFeedbackEvent) => {
    setFeedbackState(buildChatFeedbackState(event));
  }, []);

  const handleStreamToken = useCallback((event: AssistantStreamTokenEvent) => {
    setIsStreaming(true);
    setCurrentAssistantResponse((prev) => prev + event.token);
  }, []);

  const handleAssistantDone = useCallback((event: AssistantDoneEvent) => {
    turnPendingRef.current = false;
    dispatchTransport({ type: 'turnComplete' });
    setIsStreaming(false);
    appendMessage('assistant', event.full_content);
    setConversation((prev) => {
      if (!prev) {
        return prev;
      }
      return {
        ...prev,
        lesson_frame_json: event.lesson_frame,
      };
    });
    setCurrentAssistantResponse('');
    focusTextarea();
  }, [appendMessage, focusTextarea]);

  const handleUserMessageAccepted = useCallback((event: UserMessageAcceptedEvent) => {
    const pending = pendingOutboundRef.current;
    if (!pending || pending.clientMessageId !== event.client_message_id) return;

    pendingOutboundRef.current = null;
    appendMessage('user', pending.content);
    lastFeedbackRef.current = pending.feedback;
    setIsShowingLastFeedback(true);
    clearDraftFeedbackTimeout();
    clearAutocompleteTimeout();
    clearComposerState();
  }, [appendMessage, clearAutocompleteTimeout, clearComposerState, clearDraftFeedbackTimeout]);

  const handleError = useCallback((event: ErrorEvent) => {
    turnPendingRef.current = false;
    pendingOutboundRef.current = null;
    setIsStreaming(false);
    dispatchTransport({ type: 'failure', message: event.message || 'A conexão da conversa falhou. Tente novamente.' });
  }, []);

  const handleTeacherAnalysis = useCallback((event: TeacherAnalysisEvent) => {
    setTeacherAnalysis(event.analysis);
    setConversation((prev) => {
      if (!prev) {
        return prev;
      }
      return {
        ...prev,
        student_profile_json: event.student_profile,
        lesson_frame_json: event.lesson_frame,
        session_summary: event.session_summary,
      };
    });
  }, []);

  const connectWsForConversation = useCallback((conversationId: string, epoch: number) => {
    disconnectChatWs();
    activeConversationIdRef.current = conversationId;
    dispatchTransport({ type: 'transition' });

    const isCurrentConnection = () => (
      mountedRef.current
      && conversationEpochRef.current === epoch
      && activeConversationIdRef.current === conversationId
    );

    chatWsRef.current = createChatSessionWs(conversationId, {
      onDraftFeedback: (event) => {
        if (isCurrentConnection() && event.conversation_id === conversationId) handleDraftFeedback(event);
      },
      onStreamToken: (event) => {
        if (isCurrentConnection() && event.conversation_id === conversationId) handleStreamToken(event);
      },
      onAssistantDone: (event) => {
        if (isCurrentConnection() && event.conversation_id === conversationId) handleAssistantDone(event);
      },
      onUserMessageAccepted: (event) => {
        if (isCurrentConnection() && event.conversation_id === conversationId) handleUserMessageAccepted(event);
      },
      onTeacherAnalysis: (event) => {
        if (isCurrentConnection() && event.conversation_id === conversationId) handleTeacherAnalysis(event);
      },
      onError: (event) => {
        if (isCurrentConnection()) handleError(event);
      },
      onConnectionChange: (connected) => {
        if (!isCurrentConnection()) return;
        turnPendingRef.current = connected ? turnPendingRef.current : false;
        if (!connected) pendingOutboundRef.current = null;
        dispatchTransport({ type: connected ? 'connected' : 'reconnecting' });
      },
    });
  }, [disconnectChatWs, handleAssistantDone, handleDraftFeedback, handleError, handleStreamToken, handleTeacherAnalysis, handleUserMessageAccepted]);

  const beginConversationTransition = useCallback(() => {
    const epoch = ++conversationEpochRef.current;
    clearDraftFeedbackTimeout();
    clearAutocompleteTimeout();
    disconnectChatWs();
    conversationRequestAbortRef.current?.abort();
    const requestAbort = new AbortController();
    conversationRequestAbortRef.current = requestAbort;
    activeConversationIdRef.current = null;
    turnPendingRef.current = false;
    pendingOutboundRef.current = null;
    setIsStreaming(false);
    setCurrentAssistantResponse('');
    dispatchTransport({ type: 'transition' });
    return { epoch, requestAbort };
  }, [clearAutocompleteTimeout, clearDraftFeedbackTimeout, disconnectChatWs]);

  const initNewConversation = useCallback(async (missionId?: string) => {
    const { epoch, requestAbort } = beginConversationTransition();
    setIsLoading(true);
    try {
      const session = await bootstrapChatSession(userId, requestAbort.signal, missionId);
      if (!mountedRef.current || conversationEpochRef.current !== epoch) return;
      setConversation(session.conversation);
      setMessages(session.messages);
      setTeacherAnalysis(null);
      setFeedbackState(initialChatFeedbackState);
      setDraftText('');
      connectWsForConversation(session.conversation.id, epoch);
    } catch (error) {
      if (requestAbort.signal.aborted) return;
      if (mountedRef.current && conversationEpochRef.current === epoch) {
        dispatchTransport({ type: 'failure', message: strings.session.chat.startError, disconnected: true });
      }
      throw error;
    } finally {
      if (mountedRef.current && conversationEpochRef.current === epoch) {
        setIsLoading(false);
      }
      if (conversationRequestAbortRef.current === requestAbort) {
        conversationRequestAbortRef.current = null;
      }
    }
  }, [beginConversationTransition, connectWsForConversation, userId]);

  useEffect(() => {
    mountedRef.current = true;
    const initTimer = window.setTimeout(() => {
      void initNewConversation().catch(() => {});
    }, 0);
    return () => {
      mountedRef.current = false;
      window.clearTimeout(initTimer);
      conversationEpochRef.current += 1;
      conversationRequestAbortRef.current?.abort();
      disconnectChatWs();
      clearDraftFeedbackTimeout();
      clearAutocompleteTimeout();
    };
  }, [clearAutocompleteTimeout, clearDraftFeedbackTimeout, disconnectChatWs, initNewConversation]);

  const handleSwitchConversation = useCallback(async (conversationId: string) => {
    const { epoch, requestAbort } = beginConversationTransition();
    setIsLoading(true);
    try {
      // Fetch conversation detail via list + find (não existe GET /conversations/{id})
      const list = await chatApi.listConversations(userId, requestAbort.signal);
      const found = list.find((c) => c.id === conversationId);
      if (!found) throw new Error('Conversa não encontrada');

      const loaded = await chatApi.getConversationMessages(conversationId, 100, 0, requestAbort.signal);
      if (!mountedRef.current || conversationEpochRef.current !== epoch) return;
      const conversationData: ChatConversation = {
        id: found.id,
        user_id: found.user_id,
        title: found.title,
        student_profile_json: found.student_profile_json,
        lesson_frame_json: found.lesson_frame_json,
        session_summary: found.session_summary,
        created_at: found.created_at,
        updated_at: found.updated_at,
      };

      setConversation(conversationData);
      setMessages(mapConversationMessages(loaded));
      setTeacherAnalysis(null);
      setFeedbackState(initialChatFeedbackState);
      setDraftText('');
      setIsStreaming(false);
      setCurrentAssistantResponse('');
      connectWsForConversation(conversationId, epoch);
    } catch (error) {
      if (requestAbort.signal.aborted) return;
      if (mountedRef.current && conversationEpochRef.current === epoch) {
        dispatchTransport({ type: 'failure', message: strings.session.chat.openError, disconnected: true });
      }
      throw error;
    } finally {
      if (mountedRef.current && conversationEpochRef.current === epoch) {
        setIsLoading(false);
      }
      if (conversationRequestAbortRef.current === requestAbort) {
        conversationRequestAbortRef.current = null;
      }
    }
  }, [beginConversationTransition, connectWsForConversation, userId]);

  const handleNewConversation = useCallback(async () => {
    await initNewConversation();
  }, [initNewConversation]);

  const handleStartMission = useCallback(async (missionId: string) => {
    await initNewConversation(missionId);
  }, [initNewConversation]);

  const updateDraft = useCallback((newText: string, cursorPosition: number) => {
    setDraftText(newText);

    if (isShowingLastFeedback && newText.length > 0) {
      clearLastFeedbackSnapshot();
    }

    const scheduledEpoch = conversationEpochRef.current;
    const scheduledConversationId = activeConversationIdRef.current;
    const scheduledWs = chatWsRef.current;
    clearDraftFeedbackTimeout();
    draftFeedbackTimeoutRef.current = window.setTimeout(() => {
      if (
        scheduledWs
        && scheduledWs === chatWsRef.current
        && scheduledEpoch === conversationEpochRef.current
        && scheduledConversationId === activeConversationIdRef.current
      ) {
        scheduledWs.sendDraftUpdate(newText, cursorPosition);
      }
      draftFeedbackTimeoutRef.current = null;
    }, 600);

    clearAutocompleteTimeout();

    autocompleteTimeoutRef.current = window.setTimeout(() => {
      if (
        scheduledWs
        && scheduledWs === chatWsRef.current
        && scheduledEpoch === conversationEpochRef.current
        && scheduledConversationId === activeConversationIdRef.current
        && newText.trim().length > 0
      ) {
        scheduledWs.sendRequestAutocomplete(newText, 'soft');
      }
      autocompleteTimeoutRef.current = null;
    }, 1200);
  }, [
    clearAutocompleteTimeout,
    clearDraftFeedbackTimeout,
    clearLastFeedbackSnapshot,
    isShowingLastFeedback,
  ]);

  const handleDraftChange = useCallback((event: React.ChangeEvent<HTMLTextAreaElement>) => {
    updateDraft(event.target.value, event.target.selectionStart);
  }, [updateDraft]);

  const handleTranscribedDraft = useCallback((transcript: string) => {
    const cleanTranscript = transcript.trim();
    if (!cleanTranscript) return;
    const newText = draftText.trimEnd()
      ? `${draftText.trimEnd()} ${cleanTranscript}`
      : cleanTranscript;
    updateDraft(newText, newText.length);
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, [draftText, updateDraft]);

  const handleSendMessage = useCallback(() => {
    const trimmedText = draftText.trim();
    if (
      !trimmedText
      || !chatWsRef.current
      || connectionState !== 'connected'
      || turnPendingRef.current
    ) {
      return;
    }

    // Do not enqueue stale draft work after the submitted turn.
    clearDraftFeedbackTimeout();
    clearAutocompleteTimeout();
    const clientMessageId = globalThis.crypto?.randomUUID?.()
      ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const feedbackSnapshot = buildChatFeedbackSnapshot(feedbackState);
    const sent = chatWsRef.current.sendUserMessage(trimmedText, clientMessageId);
    if (!sent) {
      dispatchTransport({ type: 'failure', message: strings.session.chat.messagePreserved });
      dispatchTransport({ type: 'reconnecting' });
      return;
    }

    turnPendingRef.current = true;
    pendingOutboundRef.current = {
      clientMessageId,
      content: trimmedText,
      feedback: feedbackSnapshot,
    };
    dispatchTransport({ type: 'sendAccepted' });
  }, [
    draftText,
    feedbackState,
    connectionState,
    clearAutocompleteTimeout,
    clearDraftFeedbackTimeout,
  ]);

  const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSendMessage();
    }

    if (event.key === 'Tab' && ghostSuggestion) {
      event.preventDefault();
      setDraftText((prev) => prev + ghostSuggestion);
      setFeedbackState((prev) => clearChatGhostSuggestion(prev));
    }
  }, [ghostSuggestion, handleSendMessage]);

  const handleExitClick = useCallback(() => {
    conversationEpochRef.current += 1;
    disconnectChatWs();
    clearDraftFeedbackTimeout();
    clearAutocompleteTimeout();
    onExit();
  }, [clearAutocompleteTimeout, clearDraftFeedbackTimeout, disconnectChatWs, onExit]);

  const handleRetryConnection = useCallback(() => {
    const conversationId = activeConversationIdRef.current;
    if (!conversationId) {
      void initNewConversation().catch(() => {});
      return;
    }
    const epoch = ++conversationEpochRef.current;
    dispatchTransport({ type: 'transition' });
    connectWsForConversation(conversationId, epoch);
  }, [connectWsForConversation, initNewConversation]);

  return {
    barScore,
    currentAssistantResponse,
    draftText,
    ghostSuggestion,
    intent,
    isLoading,
    isSettingsOpen,
    isHistoryOpen,
    isTurnPending,
    isStreaming,
    connectionState,
    sessionError,
    issues,
    messageListRef,
    messages,
    microTip,
    selfCheckPrompt,
    encouragement,
    rewrite,
    showJumpToLatest,
    suggestedNextWords,
    lessonFrame: conversation?.lesson_frame_json ?? null,
    studentProfile: conversation?.student_profile_json ?? null,
    teacherAnalysis,
    textareaRef,
    title: conversation?.title || 'Conversa',
    conversationId: conversation?.id ?? null,
    topic,
    closeSettings: () => setIsSettingsOpen(false),
    handleDraftChange,
    handleExitClick,
    handleJumpToLatest,
    handleKeyDown,
    handleSendMessage,
    handleTranscribedDraft,
    openSettings: () => setIsSettingsOpen(true),
    openHistory: () => setIsHistoryOpen(true),
    closeHistory: () => setIsHistoryOpen(false),
    handleSwitchConversation,
    handleNewConversation,
    handleStartMission,
    handleRetryConnection,
  };
};
