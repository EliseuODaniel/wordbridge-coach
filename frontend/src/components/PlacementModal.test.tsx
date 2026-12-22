import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PlacementModal } from './PlacementModal';
import { api } from '../services/api';

describe('PlacementModal — IRT Adaptive Diagnostic', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runs adaptive IRT probe flow and renders final frontier summary', async () => {
    const startSpy = vi.spyOn(api, 'startPlacement').mockResolvedValue({
      session_id: 'place-1',
      question_number: 1,
      total_questions: 10,
      theta: 0.0,
      se: 1.0,
      estimated_cefr: 'A2',
      probe: {
        probe_id: 'probe-1',
        rank_band: '500-1000',
        skill_code: 'collocation',
        difficulty_b: 0.2,
        discrimination_a: 1.2,
        prompt_en: 'Choose the natural verb:',
        sentence_en: 'We need to _____ a decision before Friday.',
        options: ['make', 'do', 'take', 'have'],
        pt_br_hint: 'tomar uma decisão',
      },
    });

    const answerSpy = vi.spyOn(api, 'answerPlacement').mockResolvedValue({
      session_id: 'place-1',
      correct: true,
      correct_option: 'make',
      explanation_pt: 'Em inglês usamos a colocação natural "make a decision".',
      theta: 0.85,
      se: 0.31,
      estimated_cefr: 'B1',
      question_number: 10,
      total_questions: 10,
      completed: true,
      next_probe: null,
      summary: {
        estimated_cefr: 'B1',
        recommended_rank_floor: 1500,
        words_marked_familiar: 184,
        weakest_domains: ['prepositions', 'false_cognates'],
        rationale_pt: 'Base A1/A2 sólida; foco recomendado em colocações B1.',
      },
    });

    const onCompleted = vi.fn();
    render(
      <PlacementModal
        open={true}
        profileId="prof-1"
        onClose={vi.fn()}
        onCompleted={onCompleted}
      />,
    );

    expect(await screen.findByText(/We need to _____ a decision before Friday/i)).toBeTruthy();
    expect(startSpy).toHaveBeenCalledWith('prof-1');
    expect(screen.getByText(/CEFR estimado: A2/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /make/i }));

    await waitFor(() => {
      expect(answerSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          session_id: 'place-1',
          probe_id: 'probe-1',
          selected_option: 'make',
        }),
      );
    });

    const summary = await screen.findByTestId('placement-summary');
    expect(summary.textContent).toContain('184 palavras básicas consolidadas');
    expect(summary.textContent).toContain('B1');
    expect(onCompleted).toHaveBeenCalledTimes(1);
  });
});
