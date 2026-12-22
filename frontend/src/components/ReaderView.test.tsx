import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ReaderView } from './ReaderView';
import { api } from '../services/api';
import type { ReadingAnalyzeResponse } from '../types/contracts';

const SAMPLE_ANALYSIS: ReadingAnalyzeResponse = {
  reading: {
    id: 'starter-a1-daily-routine',
    title: 'A Calm Morning Routine',
    cefr_level: 'A1',
    domain: 'daily_routine',
    body: 'Every weekday, Lucas wakes up early.',
    glossary: { weekday: 'dia de semana' },
    word_count: 6,
  },
  known_ratio: 0.94,
  i_plus_one_score: 0.96,
  tokens: [
    {
      surface: 'Every',
      lemma: 'every',
      status: 'known',
      lexicon_entry_id: 'lex-1',
      pt_br_gloss: 'todo / cada',
      cefr_level: 'A1',
      sentence_index: 0,
    },
    {
      surface: 'weekday,',
      lemma: 'weekday',
      status: 'unknown',
      lexicon_entry_id: 'lex-512',
      pt_br_gloss: 'dia de semana',
      cefr_level: 'A2',
      sentence_index: 0,
    },
  ],
  sentences: [
    {
      index: 0,
      text_en: 'Every weekday, Lucas wakes up early.',
      unknown_lemmas: ['weekday'],
    },
  ],
};

describe('ReaderView — i+1 token click & sentence mining', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens token inspector on click and mines sentence into FSRS', async () => {
    const mineSpy = vi.spyOn(api, 'mineReadingSentence').mockResolvedValue({
      reading_id: 'starter-a1-daily-routine',
      lexicon_entry_id: 'lex-512',
      sentence_id: 'sent-901',
      card_id: 'card-901',
      target_lemma: 'weekday',
    });

    const onMinedCard = vi.fn();
    render(
      <ReaderView
        profileId="prof-1"
        initialAnalysis={SAMPLE_ANALYSIS}
        onAskAssistant={vi.fn()}
        onMinedCard={onMinedCard}
      />,
    );

    expect(screen.getByText(/94% conhecido/i)).toBeTruthy();

    // Click unknown token
    fireEvent.click(screen.getByRole('button', { name: 'weekday,' }));

    // Inspector shows PT-BR gloss (desktop + mobile peek sheet render)
    expect(screen.getAllByText('dia de semana').length).toBeGreaterThan(0);

    // Click 1-click mining button
    const mineButtons = screen.getAllByRole('button', {
      name: /Minerar frase para o FSRS/i,
    });
    fireEvent.click(mineButtons[0]);

    await waitFor(() => {
      expect(mineSpy).toHaveBeenCalledWith(
        'starter-a1-daily-routine',
        expect.objectContaining({
          profile_id: 'prof-1',
          target_lemma: 'weekday',
          pt_br_gloss: 'dia de semana',
        }),
      );
    });
    expect(onMinedCard).toHaveBeenCalledTimes(1);
  });
});
