import { describe, expect, it } from 'vitest';

import type { Profile } from './ProfileCard';
import { reconcileProfileSnapshot } from './useUserSelection';

const profile = (id: string): Profile => ({
  id,
  username: id,
  language_preference: 'pt',
  target_language: 'en',
  word_goal_rank: 100,
  created_at: '2026-08-28T00:00:00Z',
  stats: { mastered_words: 0, accuracy: 0 },
  placement: null,
});

describe('reconcileProfileSnapshot', () => {
  it('keeps a profile created while the summary request was in flight', () => {
    expect(reconcileProfileSnapshot(
      [profile('created-during-request')],
      [profile('existing')],
    ).map((item) => item.id)).toEqual([
      'existing',
      'created-during-request',
    ]);
  });
});
