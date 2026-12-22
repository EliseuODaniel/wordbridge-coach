import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SpeakConverseView } from './SpeakConverseView';
import { api } from '../services/api';

describe('SpeakConverseView — dynamic shadowing, connected speech & 4-3-2 fluency', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads dynamic shadowing queue with connected speech visual pills and switches to 4-3-2 fluency tab', async () => {
    const queueSpy = vi.spyOn(api, 'getShadowingQueue').mockResolvedValue({
      items: [
        {
          id: 'sh-1',
          card_id: 'card-77',
          cefr_level: 'B1',
          text_en: 'We are going to check it out tomorrow.',
          translation_pt: 'Vamos conferir isso amanhã.',
          connected_speech: {
            linking_cues: ['check ‿ it', 'it ‿ out'],
            weak_forms: ['to'],
            reductions: [{ written: 'going to', spoken: 'gonna', note_pt: 'redução natural em fala rápida' }],
            ed_pronunciations: [],
            pt_br_watchouts: ['evite vogal extra no final de "out"'],
          },
        },
      ],
    });
    vi.spyOn(api, 'getSpeechCapabilities').mockResolvedValue({
      tts: { available: true, engine: 'piper', voices: ['en_US'], browser_fallback: true },
      asr: { available: false, engine: 'manual' },
    });
    vi.spyOn(api, 'listMissions').mockResolvedValue([]);
    vi.spyOn(api, 'listAssistantThreads').mockResolvedValue([]);

    render(<SpeakConverseView profileId="prof-1" onAskAssistant={vi.fn()} />);

    await waitFor(() => expect(queueSpy).toHaveBeenCalledWith('prof-1', 8, expect.any(AbortSignal)));

    expect(await screen.findByText('We are going to check it out tomorrow.')).toBeTruthy();
    const pills = screen.getByTestId('connected-speech-pills');
    expect(pills.textContent).toContain('check ‿ it');
    expect(pills.textContent).toContain('going to → gonna');
    expect(pills.textContent).toContain('evite vogal extra');

    // Switch to 4-3-2 Fluency sub-tab
    fireEvent.click(screen.getByRole('tab', { name: /Fluência 4-3-2/i }));
    const fluencyPanel = screen.getByTestId('fluency-432-panel');
    expect(fluencyPanel.textContent).toContain('Técnica 4-3-2 de Fluência Oral');
    expect(fluencyPanel.textContent).toContain('1:30');

    // Switch to Classic (4m -> 3m -> 2m)
    fireEvent.click(screen.getByRole('button', { name: /Clássico \(4m → 3m → 2m\)/i }));
    expect(fluencyPanel.textContent).toContain('4:00');
  });
});
