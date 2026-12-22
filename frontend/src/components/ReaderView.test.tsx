import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ReaderView } from './ReaderView';
import { api } from '../services/api';
import * as speech from '../services/speech';
import type { ReadingAnalyzeResponse } from '../types/contracts';

const SAMPLE_ANALYSIS: ReadingAnalyzeResponse = {
  reading: {
    id: 'starter-a1-daily-routine',
    title: 'A Calm Morning Routine',
    cefr_level: 'A1',
    domain: 'daily_routine',
    body: 'Every weekday, Lucas wakes up early. He makes sure to drink water.',
    glossary: { weekday: 'dia de semana' },
    word_count: 12,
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
    {
      index: 1,
      text_en: 'He makes sure to drink water.',
      unknown_lemmas: [],
    },
  ],
  chunks: [
    {
      phrase: 'make sure',
      lemma_key: 'make_sure',
      sentence_index: 1,
      start_char: 3,
      end_char: 13,
      pt_br_gloss: 'garantir / certificar-se',
    },
  ],
};

describe('ReaderView — i+1 audio sync, chunks, clean mining & story generator', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens token inspector on click and mines sentence with clean translation_pt', async () => {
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
    expect(screen.getByText('make sure')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'weekday,' }));
    expect(screen.getAllByText('dia de semana').length).toBeGreaterThan(0);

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
          translation_pt: 'dia de semana',
        }),
      );
    });
    expect(onMinedCard).toHaveBeenCalledTimes(1);
  });

  it('plays audio-synced sentences and generates personalized i+1 FSRS stories', async () => {
    const speakSpy = vi.spyOn(speech, 'speakText').mockResolvedValue({ engine: 'browser' });
    const genSpy = vi.spyOn(api, 'generateIPlus1Story').mockResolvedValue({
      reading: {
        id: 'gen-story-1',
        title: 'A Focused Sprint Morning',
        cefr_level: 'A2',
        domain: 'work_standup',
        word_count: 95,
        source: 'fsrs_i_plus_1',
        known_ratio: 0.92,
        unknown_count: 5,
        created_at: '2026-12-22T19:00:00Z',
      },
      woven_lemmas: ['schedule', 'clarify', 'deadline'],
    });
    vi.spyOn(api, 'listReadings').mockResolvedValue([]);

    render(
      <ReaderView
        profileId="prof-1"
        initialAnalysis={SAMPLE_ANALYSIS}
        onAskAssistant={vi.fn()}
      />,
    );

    // Audio-synced player bar present with speed selector
    expect(screen.getByTestId('reader-audio-player')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: '1.15x' }));
    fireEvent.click(screen.getByRole('button', { name: /Ouvir texto sincronizado/i }));

    await waitFor(() => {
      expect(speakSpy).toHaveBeenCalledWith('Every weekday, Lucas wakes up early.', { rate: 1.15 });
    });

    // Generate i+1 story button
    fireEvent.click(screen.getByRole('button', { name: /Gerar história i\+1 \(FSRS\)/i }));

    await waitFor(() => {
      expect(genSpy).toHaveBeenCalledWith({ profile_id: 'prof-1' });
    });

    const banner = await screen.findByTestId('generated-story-banner');
    expect(banner.textContent).toContain('A Focused Sprint Morning');
    expect(banner.textContent).toContain('schedule');
    expect(banner.textContent).toContain('clarify');
  });
});
