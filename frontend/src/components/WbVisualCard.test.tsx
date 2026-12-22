import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { WbVisualCard } from './WbVisualCard';
import { extractVisualSegments } from '../utils/wbVisual';
import type { WbVisualBlock } from '../types/contracts';

describe('WbVisualCard & fenced wb-visual parser', () => {
  it('renders all 4 wb-visual kinds (metrics, steps, comparison, bars)', () => {
    const blocks: WbVisualBlock[] = [
      {
        version: 1,
        kind: 'metrics',
        title: 'Weekly Retention',
        items: [{ label: 'Observed', value: '91%', delta: '+3%', tone: 'positive' }],
      },
      {
        version: 1,
        kind: 'steps',
        title: '10-Minute Drill',
        steps: [{ step: 1, label: 'Warmup', detail: 'Review 5 verbs', status: 'done' }],
      },
      {
        version: 1,
        kind: 'comparison',
        title: 'Borrow vs Lend',
        columns: ['Word', 'Direction'],
        rows: [
          ['borrow', 'Take temporarily'],
          ['lend', 'Give temporarily'],
        ],
      },
      {
        version: 1,
        kind: 'bars',
        title: 'Mastery by Domain',
        unit: '%',
        max: 100,
        bars: [{ label: 'Work Standup', value: 64, tone: 'neutral' }],
      },
    ];

    render(
      <div>
        {blocks.map((b) => (
          <WbVisualCard key={b.kind} block={b} />
        ))}
      </div>,
    );

    expect(screen.getByTestId('wb-visual-metrics').textContent).toContain('91%');
    expect(screen.getByTestId('wb-visual-steps').textContent).toContain('Warmup');
    expect(screen.getByTestId('wb-visual-comparison').textContent).toContain('Borrow vs Lend');
    expect(screen.getByTestId('wb-visual-bars').textContent).toContain('64%');
  });

  it('extracts fenced wb-visual JSON from markdown cleanly', () => {
    const md = [
      'Resumo rápido:',
      '```wb-visual',
      JSON.stringify({
        version: 1,
        kind: 'metrics',
        title: 'Fila Hoje',
        items: [{ label: 'Pendentes', value: '14' }],
      }),
      '```',
      'Bons estudos!',
    ].join('\n');

    const parsed = extractVisualSegments(md);
    expect(parsed.segments).toHaveLength(3);
    expect(parsed.segments[0].type).toBe('markdown');
    expect(parsed.segments[1].type).toBe('visual');
    expect(parsed.segments[2].type).toBe('markdown');
  });
});
