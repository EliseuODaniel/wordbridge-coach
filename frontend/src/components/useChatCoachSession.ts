import type React from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import {
  chatApi,
  type AssistantDoneEvent,
  type AssistantStreamTokenEvent,
  type ChatConversation,
  type DraftFeedbackEvent,
  type TeacherAnalysisEvent,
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

interface UseChatCoachSessionResult {
  barScore: number;
  currentAssistantResponse: string;
  draftText: string;
  ghostSuggestion: string | null;
  intent: string | null;
  isLoading: boolean;
  isSettingsOpen: boolean;
  isHistoryOpen: boolean;
  isStreaming: boolean;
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
  openSettings: () => void;
  openHistory: () => void;
  closeHistory: () => void;
  handleSwitchConversation: (conversationId: string) => Promise<void>;
  handleNewConversation: () => Promise<void>;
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
  const chatWsRef = useRef<ChatWS | null>(null);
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
    clearComposerState();
    focusTextarea();
  }, [appendMessage, clearComposerState, focusTextarea]);

  const handleError = useCallback(() => {
    // WebSocket errors are surfaced via the chat UI; keep channel silent in production.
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

  const connectWsForConversation = useCallback((conversationId: string) => {
    disconnectChatWs();
    chatWsRef.current = createChatSessionWs(conversationId, {
      onDraftFeedback: handleDraftFeedback,
      onStreamToken: handleStreamToken,
      onAssistantDone: handleAssistantDone,
      onTeacherAnalysis: handleTeacherAnalysis,
      onError: handleError,
      onConnectionChange: () => {},
    });
  }, [disconnectChatWs, handleAssistantDone, handleDraftFeedback, handleError, handleStreamToken, handleTeacherAnalysis]);

  const initNewConversation = useCallback(async () => {
    setIsLoading(true);
    try {
      const session = await bootstrapChatSession(userId);
      setConversation(session.conversation);
      setMessages(session.messages);
      setTeacherAnalysis(null);
      setFeedbackState(initialChatFeedbackState);
      setDraftText('');
      connectWsForConversation(session.conversation.id);
    } finally {
      setIsLoading(false);
    }
  }, [connectWsForConversation, userId]);

  useEffect(() => {
    initNewConversation();
    return () => {
      disconnectChatWs();
      clearDraftFeedbackTimeout();
      clearAutocompleteTimeout();
    };
  }, [clearAutocompleteTimeout, clearDraftFeedbackTimeout, disconnectChatWs, initNewConversation]);

  const handleSwitchConversation = useCallback(async (conversationId: string) => {
    setIsLoading(true);
    try {
      // Fetch conversation detail via list + find (não existe GET /conversations/{id})
      const list = await chatApi.listConversations(userId);
      const found = list.find((c) => c.id === conversationId);
      if (!found) throw new Error('Conversa não encontrada');

      const loaded = await chatApi.getConversationMessages(conversationId);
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
      connectWsForConversation(conversationId);
    } finally {
      setIsLoading(false);
    }
  }, [connectWsForConversation, userId]);

  const handleNewConversation = useCallback(async () => {
    await initNewConversation();
  }, [initNewConversation]);

  const handleDraftChange = useCallback((event: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newText = event.target.value;
    setDraftText(newText);

    if (isShowingLastFeedback && newText.length > 0) {
      clearLastFeedbackSnapshot();
    }

    const cursorPosition = event.target.selectionStart;
    clearDraftFeedbackTimeout();
    draftFeedbackTimeoutRef.current = window.setTimeout(() => {
      if (chatWsRef.current && conversation) {
        chatWsRef.current.sendDraftUpdate(newText, cursorPosition);
      }
      draftFeedbackTimeoutRef.current = null;
    }, 600);

    clearAutocompleteTimeout();

    autocompleteTimeoutRef.current = window.setTimeout(() => {
      if (chatWsRef.current && newText.trim().length > 0) {
        chatWsRef.current.sendRequestAutocomplete(newText, 'soft');
      }
      autocompleteTimeoutRef.current = null;
    }, 1200);
  }, [
    clearAutocompleteTimeout,
    clearDraftFeedbackTimeout,
    clearLastFeedbackSnapshot,
    conversation,
    isShowingLastFeedback,
  ]);

  const handleSendMessage = useCallback(() => {
    const trimmedText = draftText.trim();
    if (!trimmedText || !chatWsRef.current || isStreaming) {
      return;
    }

    appendMessage('user', trimmedText);
    lastFeedbackRef.current = buildChatFeedbackSnapshot(feedbackState);
    setIsShowingLastFeedback(true);
    clearDraftFeedbackTimeout();
    chatWsRef.current.sendUserMessage(trimmedText);
    clearComposerState();
    clearAutocompleteTimeout();
    focusTextarea();
  }, [
    appendMessage,
    clearAutocompleteTimeout,
    clearDraftFeedbackTimeout,
    clearComposerState,
    draftText,
    feedbackState,
    focusTextarea,
    isStreaming,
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
    disconnectChatWs();
    clearAutocompleteTimeout();
    onExit();
  }, [clearAutocompleteTimeout, disconnectChatWs, onExit]);

  return {
    barScore,
    currentAssistantResponse,
    draftText,
    ghostSuggestion,
    intent,
    isLoading,
    isSettingsOpen,
    isHistoryOpen,
    isStreaming,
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
    openSettings: () => setIsSettingsOpen(true),
    openHistory: () => setIsHistoryOpen(true),
    closeHistory: () => setIsHistoryOpen(false),
    handleSwitchConversation,
    handleNewConversation,
  };
};
