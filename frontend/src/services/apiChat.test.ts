import { describe, expect, it } from 'vitest';

import { parseWebSocketServerEvent } from './apiChat';

describe('parseWebSocketServerEvent', () => {
  it('accepts a complete assistant token event', () => {
    expect(parseWebSocketServerEvent({
      type: 'assistant_stream_token',
      conversation_id: 'conversation-1',
      token: 'Hello',
    })).toEqual({
      type: 'assistant_stream_token',
      conversation_id: 'conversation-1',
      token: 'Hello',
    });
  });

  it('rejects malformed and unknown external events', () => {
    expect(parseWebSocketServerEvent({ type: 'assistant_stream_token', token: 'Hello' })).toBeNull();
    expect(parseWebSocketServerEvent({ type: 'unexpected', content: 'ignored' })).toBeNull();
    expect(parseWebSocketServerEvent('not-json-object')).toBeNull();
  });
});
