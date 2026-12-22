import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { StudyView } from './StudyView';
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
  interval_previews: {
    again_days: 0.01,
    hard_days: 2.1,
    good_days: 5.4,
    easy_days: 9.8,
  },
};

describe('StudyView — non-punitive coaching & Por quê? storyboard', () => {
  it('shows warm amber per-constraint diagnostics on try 1 and gentle reveal on try 2', async () => {
    render(
      <StudyView
        profileId="prof-1"
        initialItem={SAMPLE_ITEM}
        onAskAssistant={vi.fn()}
      />,
    );

    const input = screen.getByLabelText(/Completar lacuna/i);
    const checkBtn = screen.getByRole('button', { name: 'Verificar' });

    // Try 1: wrong answer starting with same letter ('sched')
    fireEvent.change(input, { target: { value: 'sched' } });
    fireEvent.click(checkBtn);

    const banner1 = await screen.findByTestId('study-amber-feedback');
    expect(banner1.textContent).toContain('Quase lá — tente mais uma vez');
    expect(banner1.textContent).toContain('✓');
    expect(banner1.textContent).toContain('×');
    expect(banner1.textContent).not.toContain('Forma esperada:');

    // Try 2: second wrong attempt unlocks gentle reveal
    fireEvent.change(input, { target: { value: 'wrong' } });
    fireEvent.click(checkBtn);

    const banner2 = await screen.findByTestId('study-amber-feedback');
    expect(banner2.textContent).toContain('2ª tentativa — revelação gentil disponível');
    expect(banner2.textContent).toContain('schedule');
  });

  it('opens the 3-slide Por quê? visual storyboard modal and navigates slides', () => {
    render(
      <StudyView
        profileId="prof-1"
        initialItem={SAMPLE_ITEM}
        onAskAssistant={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Por quê\?/i }));
    const dialog = screen.getByRole('dialog', { name: /Storyboard visual/i });
    expect(dialog.textContent).toContain('Slide 1 de 3');
    expect(dialog.textContent).toContain('1. Contexto & Núcleo');

    fireEvent.click(screen.getByRole('button', { name: /Próximo/i }));
    expect(dialog.textContent).toContain('Slide 2 de 3');
    expect(dialog.textContent).toContain('2. Contraste PT ↔ EN');

    fireEvent.click(screen.getByRole('button', { name: /Próximo/i }));
    expect(dialog.textContent).toContain('Slide 3 de 3');
    expect(dialog.textContent).toContain('3. Retenção FSRS-6');
  });
});
