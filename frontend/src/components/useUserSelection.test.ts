import { describe, expect, it } from 'vitest';

import type { Profile } from './ProfileCard';
import { mergeProfileEnrichment } from './useUserSelection';

const profile = (id: string, username: string): Profile => ({
  id,
  username,
  language_preference: 'pt',
  target_language: 'en',
  word_goal_rank: 100,
  created_at: '2026-08-28T00:00:00Z',
  stats: { mastered_words: 0, accuracy: 0 },
  placement: null,
});

describe('mergeProfileEnrichment', () => {
  it('enriches known profiles without removing a profile created during the request', () => {
    const edited = { ...profile('existing', 'Nome editado') };
    const createdWhileLoading = profile('new', 'Perfil novo');
    const staleResponse = {
      ...profile('existing', 'Nome antigo'),
      stats: { mastered_words: 12, accuracy: 0.75 },
    };

    const result = mergeProfileEnrichment(
      [edited, createdWhileLoading],
      [staleResponse],
    );

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      id: 'existing',
      username: 'Nome editado',
      stats: { mastered_words: 12, accuracy: 0.75 },
    });
    expect(result[1]).toEqual(createdWhileLoading);
  });
});
