import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { StudyView } from './StudyView';
import { api } from '../services/api';
import type { StudyItem } from '../types/contracts';

const SAMPLE_ITEM: StudyItem = {
  card_id: 'card-1',
  lexicon_entry_id: 'lex-101',
  sentence_id: 'sent-55',
  card_type: 'cloze',
  state: 'review',
  lemma: 'schedule',
  display_text: 'schedule',
  ipa: '/ˈskedʒuːl/',
  cefr_level: 'A2',
  domain: 'work_standup',
  pt_br_gloss: 'cronograma / agenda',
  definition_en: 'a plan of activities and times',
  prompt_en: "Let's check the _____ before booking the call.",
  full_sentence_en: "Let's check the schedule before booking the call.",
  translation_pt: 'Vamos verificar a agenda antes de marcar a chamada.',
  cloze_target: 'schedule',
  due_at: '2026-12-22T18:00:00Z',
  stability: 4.2,
  difficulty: 5.1,
  reps: 3,
  lapses: 0,
  fading_stage: 2,
  why_now: 'Recuperabilidade caiu para 88% — revisão ideal antes do esquecimento.',
  chunk_tiles: ['before', 'the schedule', "Let's check", 'booking the call.'],
  distractors: [
    { lexicon_entry_id: 'lex-201', lemma: 'calendar', display_text: 'calendar', pt_br_gloss: 'calendário' },
    { lexicon_entry_id: 'lex-202', lemma: 'timeline', display_text: 'timeline', pt_br_gloss: 'linha do tempo' },
    { lexicon_entry_id: 'lex-203', lemma: 'agenda', display_text: 'agenda', pt_br_gloss: 'pauta' },
  ],
  interval_previews: {
    again_days: 0.01,
    hard_days: 2.1,
    good_days: 5.4,
    easy_days: 9.8,
  },
};

describe('StudyView — v2.1 real backend evaluation, L1 trap, distractors & chunk assembly', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders backend POS/CEFR distractors in stage 1 (zero hardcoded pool)', () => {
    const recogItem: StudyItem = {
      ...SAMPLE_ITEM,
      card_type: 'recognition',
      fading_stage: 1,
    };

    render(
      <StudyView
        profileId="prof-1"
        initialItem={recogItem}
        onAskAssistant={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: /schedule/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /calendar/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /timeline/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /agenda/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /invoice/i })).toBeNull();
  });

  it('shows real backend constraints and warm amber PT-BR -> EN L1 trap card on try 1', async () => {
    const submitSpy = vi.spyOn(api, 'submitStudyAnswer').mockResolvedValueOnce({
      card_id: 'card-1',
      review_log_id: 'rev-1',
      accepted: false,
      score: 0.35,
      feedback: 'Quase lá — atenção ao falso cognato.',
      expected_text: 'schedule',
      applied_rating: 1,
      next_state: 'relearning',
      stability: 2.0,
      difficulty: 5.5,
      scheduled_days: 0.01,
      due_at: '2026-12-22T18:10:00Z',
      constraints: [
        { label: 'Começa com "s"', passed: true, detail: 'início correto' },
        { label: 'Termo exato no contexto', passed: false, detail: 'tente novamente' },
      ],
      hint: { level: 1, text: 'Refere-se ao cronograma de horários.', reveals_answer: false },
      l1_trap: {
        id: 'trap-agenda-schedule',
        category: 'false_cognate',
        pt_br_pattern: 'Confundir "agenda" (pauta) com "schedule" (horários)',
        wrong_example: 'check my agenda for Tuesday',
        natural_en: 'check my schedule for Tuesday',
        explanation_pt: 'Em inglês, agenda costuma ser a pauta de uma reunião.',
        tip_pt: 'Para horários do dia, prefira schedule ou calendar.',
      },
      storyboard: [
        {
          step: 1,
          title: 'Contexto real',
          visual_cue: 'schedule = cronograma',
          explanation_pt: 'Usa-se schedule para horários e compromissos.',
        },
      ],
    });

    render(
      <StudyView
        profileId="prof-1"
        initialItem={SAMPLE_ITEM}
        onAskAssistant={vi.fn()}
      />,
    );

    const input = screen.getByLabelText(/Completar lacuna/i);
    fireEvent.change(input, { target: { value: 's-agenda' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verificar' }));

    await waitFor(() => expect(submitSpy).toHaveBeenCalledTimes(1));

    const banner = await screen.findByTestId('study-amber-feedback');
    expect(banner.textContent).toContain('Quase lá — tente mais uma vez');
    expect(banner.textContent).toContain('✓');
    expect(banner.textContent).toContain('×');
    expect(banner.textContent).toContain('Refere-se ao cronograma de horários.');

    const trapCard = await screen.findByTestId('l1-trap-callout');
    expect(trapCard.textContent).toContain('Armadilha PT-BR → EN');
    expect(trapCard.textContent).toContain('check my schedule for Tuesday');
  });

  it('assembles a sentence with tactile chunk tiles and submits chunk_assembly mode', async () => {
    const submitSpy = vi.spyOn(api, 'submitStudyAnswer').mockResolvedValueOnce({
      card_id: 'card-1',
      review_log_id: 'rev-2',
      accepted: true,
      score: 1.0,
      feedback: 'Ordem natural perfeita!',
      expected_text: "Let's check the schedule before booking the call.",
      applied_rating: 3,
      next_state: 'review',
      stability: 6.5,
      difficulty: 4.9,
      scheduled_days: 6.5,
      due_at: '2026-12-29T18:00:00Z',
    });

    render(
      <StudyView
        profileId="prof-1"
        initialItem={SAMPLE_ITEM}
        initialMode="chunks"
        onAskAssistant={vi.fn()}
      />,
    );

    expect(screen.getByTestId('chunk-assembly-widget')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Let's check/i }));
    fireEvent.click(screen.getByRole('button', { name: /the schedule/i }));
    fireEvent.click(screen.getByRole('button', { name: /before/i }));
    fireEvent.click(screen.getByRole('button', { name: /booking the call\./i }));

    fireEvent.click(screen.getByRole('button', { name: 'Verificar' }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: 'chunk_assembly',
          response_text: "Let's check the schedule before booking the call.",
        }),
      );
    });

    expect(await screen.findByTestId('study-success-feedback')).toBeTruthy();
  });
});
