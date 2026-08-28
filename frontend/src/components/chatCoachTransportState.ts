export type ChatConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface ChatTransportState {
  connectionState: ChatConnectionState;
  isTurnPending: boolean;
  sessionError: string | null;
}

export type ChatTransportAction =
  | { type: 'transition' }
  | { type: 'connected' }
  | { type: 'reconnecting' }
  | { type: 'sendAccepted' }
  | { type: 'turnComplete' }
  | { type: 'failure'; message: string; disconnected?: boolean };

export const initialChatTransportState: ChatTransportState = {
  connectionState: 'connecting',
  isTurnPending: false,
  sessionError: null,
};

export function chatTransportReducer(
  state: ChatTransportState,
  action: ChatTransportAction,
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
