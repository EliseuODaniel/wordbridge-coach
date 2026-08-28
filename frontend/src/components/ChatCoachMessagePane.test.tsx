// @vitest-environment jsdom

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ChatCoachMessagePane from './ChatCoachMessagePane';
import type { MessageDisplay } from './chatCoachSessionHelpers';
import { audioService } from '../services/audio';

vi.mock('../services/audio', () => ({
  audioService: {
    playSentenceAudio: vi.fn().mockResolvedValue(undefined),
    stopCurrentAudio: vi.fn(),
  },
}));

const message = (id: string, role: MessageDisplay['role'], content: string): MessageDisplay => ({
  id,
  role,
  content,
  timestamp: new Date('2026-08-28T00:00:00'),
});

describe('ChatCoachMessagePane auto-listen', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it('reads only a new assistant response after the learner opts in', async () => {
    const user = userEvent.setup();
    const props = {
      conversationId: 'conversation-1',
      isStreaming: false,
      currentAssistantResponse: '',
      showJumpToLatest: false,
      messageListRef: { current: null },
      onJumpToLatest: vi.fn(),
      language: 'en',
    };
    const { rerender } = render(
      <ChatCoachMessagePane {...props} messages={[message('user-1', 'user', 'Hello')]} />,
    );
    await user.click(screen.getByRole('checkbox', { name: 'Ouvir novas respostas automaticamente' }));

    rerender(
      <ChatCoachMessagePane
        {...props}
        messages={[
          message('user-1', 'user', 'Hello'),
          message('assistant-1', 'assistant', 'Hello! Let us talk about music.'),
        ]}
      />,
    );

    await waitFor(() => expect(audioService.playSentenceAudio).toHaveBeenCalledWith(
      'Hello! Let us talk about music.',
      'en',
    ));
    expect(window.localStorage.getItem('wordbridge-chat-auto-listen')).toBe('true');
  });
});
