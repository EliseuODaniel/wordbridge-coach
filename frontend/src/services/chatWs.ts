/**
 * WebSocket Client for Chat Coach Mode
 *
 * Features:
 * - Automatic reconnection with exponential backoff
 * - Latest-only backpressure for generative draft feedback
 * - Event handlers for all server events
 * - Heartbeat/ping-pong mechanism
 */

import type {
  DraftUpdateEvent,
  UserMessageEvent,
  RequestAutocompleteEvent,
  PingEvent,
  WebSocketServerEvent,
  DraftFeedbackEvent,
  AssistantStreamTokenEvent,
  AssistantDoneEvent,
  UserMessageAcceptedEvent,
  TeacherAnalysisEvent,
  PongEvent,
  ErrorEvent,
} from './apiChat';
import { parseWebSocketServerEvent } from './apiChat';
import { buildChatWebSocketUrl } from './transportUrls';

export type { WebSocketServerEvent };

export interface ChatWSConfig {
  conversationId: string;
  onDraftFeedback?: (event: DraftFeedbackEvent) => void;
  onStreamToken?: (event: AssistantStreamTokenEvent) => void;
  onAssistantDone?: (event: AssistantDoneEvent) => void;
  onUserMessageAccepted?: (event: UserMessageAcceptedEvent) => void;
  onTeacherAnalysis?: (event: TeacherAnalysisEvent) => void;
  onPong?: (event: PongEvent) => void;
  onError?: (event: ErrorEvent) => void;
  onConnectionChange?: (connected: boolean) => void;
}

type ChatWSClientEvent =
  | DraftUpdateEvent
  | UserMessageEvent
  | RequestAutocompleteEvent
  | PingEvent;

export class ChatWS {
  private ws: WebSocket | null = null;
  private conversationId: string;
  private config: ChatWSConfig;
  private reconnectTimeout: number | null = null;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 10;
  private reconnectDelays = [500, 1000, 2000, 5000]; // Exponential backoff (ms)
  private isIntentionalClose = false;

  // Throttling for draft_update events
  private lastDraftUpdate = 0;
  private draftUpdateThrottleMs = 50; // Client-side throttle (backend has 90ms)
  private draftEvaluationInFlight = false;
  private queuedDraftUpdate: { draftText: string; cursor: number } | null = null;
  private queuedAutocomplete: { draftText: string; mode: 'soft' | 'hard' } | null = null;

  // Heartbeat
  private heartbeatInterval: number | null = null;
  private heartbeatIntervalMs = 30000; // Send ping every 30s

  constructor(config: ChatWSConfig) {
    this.conversationId = config.conversationId;
    this.config = config;
    this.connect();
  }

  /**
   * Connect to WebSocket server
   */
  private connect(): void {
    if (this.ws) {
      return; // Already connected
    }

    const wsUrl = this.getWebSocketUrl();
    try {
      this.ws = new WebSocket(wsUrl);

      this.ws.onopen = () => {
        this.reconnectAttempts = 0;
        this.startHeartbeat();
        this.config.onConnectionChange?.(true);
      };

      this.ws.onmessage = (event) => {
        this.handleMessage(event.data);
      };

      this.ws.onclose = () => {
        this.stopHeartbeat();
        this.draftEvaluationInFlight = false;
        this.queuedDraftUpdate = null;
        this.queuedAutocomplete = null;
        this.ws = null;
        this.config.onConnectionChange?.(false);

        // Attempt reconnection if not intentional
        if (!this.isIntentionalClose) {
          this.scheduleReconnect();
        }
      };

      this.ws.onerror = () => {
        this.config.onConnectionChange?.(false);
      };
    } catch {
      this.config.onConnectionChange?.(false);
      this.scheduleReconnect();
    }
  }

  /**
   * Get WebSocket URL for the conversation
   */
  private getWebSocketUrl(): string {
    return buildChatWebSocketUrl(this.conversationId);
  }

  /**
   * Handle incoming message from server
   */
  private handleMessage(data: string): void {
    try {
      const event = parseWebSocketServerEvent(JSON.parse(data));
      if (!event) throw new Error('Invalid WebSocket server event');

      switch (event.type) {
        case 'draft_feedback':
          this.config.onDraftFeedback?.(event);
          this.draftEvaluationInFlight = false;
          this.flushQueuedDraftWork(event.draft);
          break;

        case 'assistant_stream_token':
          this.config.onStreamToken?.(event);
          break;

        case 'assistant_done':
          this.config.onAssistantDone?.(event);
          break;

        case 'user_message_accepted':
          this.config.onUserMessageAccepted?.(event);
          break;

        case 'teacher_analysis':
          this.config.onTeacherAnalysis?.(event);
          break;

        case 'pong':
          this.config.onPong?.(event);
          break;

        case 'error':
          this.draftEvaluationInFlight = false;
          this.config.onError?.(event);
          break;

        default:
          this.config.onError?.({
            type: 'error',
            code: 'UNKNOWN_EVENT',
            message: 'Evento desconhecido recebido do servidor.',
          });
      }
    } catch {
      this.config.onError?.({
        type: 'error',
        code: 'INVALID_EVENT',
        message: 'O servidor enviou uma resposta inválida.',
      });
    }
  }

  /**
   * Schedule reconnection with exponential backoff
   */
  private scheduleReconnect(): void {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      this.config.onError?.({
        type: 'error',
        code: 'RECONNECT_EXHAUSTED',
        message: 'Não foi possível restabelecer a conexão.',
      });
      return;
    }

    // Get delay based on attempt number (cycle through delays)
    const delayIndex = Math.min(this.reconnectAttempts, this.reconnectDelays.length - 1);
    const delay = this.reconnectDelays[delayIndex];

    this.reconnectTimeout = window.setTimeout(() => {
      this.reconnectAttempts++;
      this.connect();
    }, delay);
  }

  /**
   * Start heartbeat ping interval
   */
  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatInterval = window.setInterval(() => {
      this.sendPing();
    }, this.heartbeatIntervalMs);
  }

  /**
   * Stop heartbeat
   */
  private stopHeartbeat(): void {
    if (this.heartbeatInterval) {
      window.clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }

  /**
   * Send draft_update event (with throttling)
   */
  sendDraftUpdate(draftText: string, cursor: number): boolean {
    const now = Date.now();

    // Client-side throttle (backend has additional 90ms throttle)
    if (now - this.lastDraftUpdate < this.draftUpdateThrottleMs) {
      return false;
    }

    if (this.draftEvaluationInFlight) {
      this.queuedDraftUpdate = { draftText, cursor };
      if (this.queuedAutocomplete?.draftText !== draftText) {
        this.queuedAutocomplete = null;
      }
      return true;
    }

    this.lastDraftUpdate = now;
    return this.sendDraftUpdateNow(draftText, cursor, now);
  }

  private sendDraftUpdateNow(draftText: string, cursor: number, now = Date.now()): boolean {
    const event: DraftUpdateEvent = {
      type: 'draft_update',
      conversation_id: this.conversationId,
      draft_text: draftText,
      cursor,
      client_ts_ms: now,
    };

    const sent = this.send(event);
    this.draftEvaluationInFlight = sent;
    return sent;
  }

  /**
   * Send user_message event
   */
  sendUserMessage(content: string, clientMessageId: string): boolean {
    // The server cancels expendable draft work when a turn is submitted.
    this.draftEvaluationInFlight = false;
    this.queuedDraftUpdate = null;
    this.queuedAutocomplete = null;
    const event: UserMessageEvent = {
      type: 'user_message',
      conversation_id: this.conversationId,
      client_message_id: clientMessageId,
      content,
      client_ts_ms: Date.now(),
    };

    return this.send(event);
  }

  /**
   * Send request_autocomplete event
   */
  sendRequestAutocomplete(draftText: string, mode: 'soft' | 'hard' = 'soft'): boolean {
    if (this.draftEvaluationInFlight) {
      this.queuedAutocomplete = { draftText, mode };
      return true;
    }

    return this.sendAutocompleteNow(draftText, mode);
  }

  private sendAutocompleteNow(draftText: string, mode: 'soft' | 'hard'): boolean {
    const event: RequestAutocompleteEvent = {
      type: 'request_autocomplete',
      conversation_id: this.conversationId,
      draft_text: draftText,
      client_ts_ms: Date.now(),
      mode,
    };

    const sent = this.send(event);
    this.draftEvaluationInFlight = sent;
    return sent;
  }

  private flushQueuedDraftWork(lastEvaluatedDraft: string): void {
    const queuedDraft = this.queuedDraftUpdate;
    this.queuedDraftUpdate = null;
    if (queuedDraft && queuedDraft.draftText !== lastEvaluatedDraft) {
      this.sendDraftUpdateNow(queuedDraft.draftText, queuedDraft.cursor);
      return;
    }

    const queuedAutocomplete = this.queuedAutocomplete;
    this.queuedAutocomplete = null;
    if (queuedAutocomplete && queuedAutocomplete.draftText === lastEvaluatedDraft) {
      this.sendAutocompleteNow(queuedAutocomplete.draftText, queuedAutocomplete.mode);
    }
  }

  /**
   * Send ping event
   */
  private sendPing(): void {
    const event: PingEvent = {
      type: 'ping',
      ts: Date.now(),
    };

    this.send(event);
  }

  /**
   * Send event to server
   */
  private send(event: ChatWSClientEvent): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(event));
      return true;
    }
    return false;
  }

  /**
   * Close WebSocket connection (intentional)
   */
  disconnect(): void {
    this.isIntentionalClose = true;
    this.draftEvaluationInFlight = false;
    this.queuedDraftUpdate = null;
    this.queuedAutocomplete = null;

    // Clear reconnect timeout
    if (this.reconnectTimeout) {
      window.clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }

    // Stop heartbeat
    this.stopHeartbeat();

    // Close WebSocket
    if (this.ws) {
      this.ws.close(1000, 'User disconnected');
      this.ws = null;
    }

    this.config.onConnectionChange?.(false);
  }

  /**
   * Check if WebSocket is connected
   */
  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }
}

export default ChatWS;
