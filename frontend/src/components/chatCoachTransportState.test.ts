import { describe, expect, it } from 'vitest';

import {
  chatTransportReducer,
  initialChatTransportState,
} from './chatCoachTransportState';

describe('chatTransportReducer', () => {
  it('models a successful connected turn without clearing state prematurely', () => {
    const connected = chatTransportReducer(initialChatTransportState, { type: 'connected' });
    const pending = chatTransportReducer(connected, { type: 'sendAccepted' });
    const completed = chatTransportReducer(pending, { type: 'turnComplete' });

    expect(connected.connectionState).toBe('connected');
    expect(pending).toMatchObject({ connectionState: 'connected', isTurnPending: true });
    expect(completed).toEqual({
      connectionState: 'connected',
      isTurnPending: false,
      sessionError: null,
    });
  });

  it('clears pending work on reconnect and preserves an actionable failure', () => {
    const pending = {
      connectionState: 'connected' as const,
      isTurnPending: true,
      sessionError: null,
    };
    const reconnecting = chatTransportReducer(pending, { type: 'reconnecting' });
    const failed = chatTransportReducer(reconnecting, {
      type: 'failure',
      message: 'Falha no transporte',
      disconnected: true,
    });

    expect(reconnecting.isTurnPending).toBe(false);
    expect(failed).toEqual({
      connectionState: 'disconnected',
      isTurnPending: false,
      sessionError: 'Falha no transporte',
    });
  });

  it('resets stale errors and pending state when changing conversations', () => {
    const stale = {
      connectionState: 'disconnected' as const,
      isTurnPending: true,
      sessionError: 'stale',
    };

    expect(chatTransportReducer(stale, { type: 'transition' }))
      .toEqual(initialChatTransportState);
  });
});
