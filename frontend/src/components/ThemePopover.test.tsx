import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { ThemePopover } from './ThemePopover';
import {
  applyThemeToDocument,
  PALETTE_STORAGE_KEY,
  type PaletteId,
} from '../theme/palettes';

function ThemeHarness() {
  const [palette, setPalette] = useState<PaletteId>('parchment');
  const [reduceMotion, setReduceMotion] = useState(false);

  return (
    <ThemePopover
      palette={palette}
      onSelectPalette={(next) => {
        setPalette(next);
        applyThemeToDocument(next);
      }}
      reduceMotion={reduceMotion}
      onToggleReduceMotion={setReduceMotion}
    />
  );
}

describe('ThemePopover & 5-Palette Sync', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove('dark');
    document.documentElement.dataset.theme = 'parchment';
  });

  it('switches between light and dark palettes, syncs .dark class, and persists wb_palette_v2', () => {
    render(<ThemeHarness />);

    const trigger = screen.getByRole('button', { name: /Aparência e paleta/i });
    fireEvent.click(trigger);

    // Switch to Obsidian (dark)
    fireEvent.click(screen.getByRole('button', { name: /Obsidian/i }));
    expect(document.documentElement.dataset.theme).toBe('obsidian');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(window.localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('obsidian');

    // Switch to Midnight (dark)
    fireEvent.click(screen.getByRole('button', { name: /Midnight/i }));
    expect(document.documentElement.dataset.theme).toBe('midnight');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    // Switch to Sepia (light)
    fireEvent.click(screen.getByRole('button', { name: /Sépia/i }));
    expect(document.documentElement.dataset.theme).toBe('sepia');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('sepia');

    // Switch to E-Ink AAA (light)
    fireEvent.click(screen.getByRole('button', { name: /E-Ink AAA/i }));
    expect(document.documentElement.dataset.theme).toBe('eink');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });
});
