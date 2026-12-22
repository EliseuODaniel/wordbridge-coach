import React from 'react';
import { CheckCircle2, Circle, Sparkles } from 'lucide-react';
import type { VisualTone, WbVisualBlock } from '../types/contracts';

const toneStyles = (tone?: VisualTone): { color: string; bg: string } => {
  switch (tone) {
    case 'positive':
      return { color: 'var(--success-ink)', bg: 'var(--success-bg)' };
    case 'warning':
      return { color: 'var(--amber-ink)', bg: 'var(--amber-bg)' };
    case 'negative':
      return { color: 'var(--amber-ink)', bg: 'var(--amber-bg)' };
    default:
      return { color: 'var(--ink-secondary)', bg: 'var(--bg-elevated)' };
  }
};

const barFillColor = (tone?: VisualTone): string => {
  switch (tone) {
    case 'positive':
      return 'var(--success-border)';
    case 'warning':
    case 'negative':
      return 'var(--amber-border)';
    default:
      return 'var(--accent)';
  }
};

export const WbVisualCard: React.FC<{ block: WbVisualBlock }> = ({ block }) => {
  return (
    <div
      data-testid={`wb-visual-${block.kind}`}
      className="rounded-xl border p-3.5 text-sm"
      style={{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mb-2.5 flex items-start justify-between gap-2">
        <div>
          <h4 className="font-semibold leading-snug" style={{ color: 'var(--ink-primary)' }}>
            {block.title}
          </h4>
          {block.subtitle && (
            <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
              {block.subtitle}
            </p>
          )}
        </div>
        <span
          className="rounded-md px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide"
          style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--ink-muted)' }}
        >
          {block.kind}
        </span>
      </div>

      {block.kind === 'metrics' && (
        <div className="grid grid-cols-2 gap-2">
          {block.items.map((item, idx) => {
            const tone = toneStyles(item.tone);
            return (
              <div
                key={`${item.label}-${idx}`}
                className="rounded-lg border p-2.5"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  {item.label}
                </div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span
                    className="text-lg font-semibold tabular-nums"
                    style={{ color: 'var(--ink-primary)' }}
                  >
                    {item.value}
                  </span>
                  {item.delta && (
                    <span
                      className="rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums"
                      style={{ backgroundColor: tone.bg, color: tone.color }}
                    >
                      {item.delta}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {block.kind === 'steps' && (
        <ol className="space-y-2">
          {block.steps.map((step) => (
            <li
              key={step.step}
              className="flex items-start gap-2.5 rounded-lg border px-2.5 py-2"
              style={{
                backgroundColor:
                  step.status === 'active' ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                borderColor:
                  step.status === 'active' ? 'var(--accent)' : 'var(--border-subtle)',
              }}
            >
              <span className="mt-0.5 shrink-0" aria-hidden="true">
                {step.status === 'done' ? (
                  <CheckCircle2 className="h-4 w-4" style={{ color: 'var(--success-ink)' }} />
                ) : step.status === 'active' ? (
                  <Sparkles className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                ) : (
                  <Circle className="h-4 w-4" style={{ color: 'var(--ink-muted)' }} />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <span className="tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                    {step.step}.
                  </span>
                  <span style={{ color: 'var(--ink-primary)' }}>{step.label}</span>
                </div>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                  {step.detail}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}

      {block.kind === 'comparison' && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                {block.columns.map((col, idx) => (
                  <th
                    key={`${col}-${idx}`}
                    className="px-2 py-1.5 font-semibold"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rowIdx) => (
                <tr
                  key={rowIdx}
                  style={{
                    borderBottom:
                      rowIdx < block.rows.length - 1
                        ? '1px solid var(--border-subtle)'
                        : undefined,
                  }}
                >
                  {row.map((cell, cellIdx) => (
                    <td
                      key={cellIdx}
                      className={`px-2 py-1.5 ${cellIdx === 0 ? 'font-medium' : ''}`}
                      style={{ color: 'var(--ink-primary)' }}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {block.kind === 'bars' && (
        <div className="space-y-2.5">
          {block.bars.map((bar, idx) => {
            const maxVal = block.max && block.max > 0 ? block.max : 100;
            const pct = Math.max(0, Math.min(100, (bar.value / maxVal) * 100));
            return (
              <div key={`${bar.label}-${idx}`}>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span style={{ color: 'var(--ink-primary)' }}>{bar.label}</span>
                  <span className="font-medium tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                    {bar.value}
                    {block.unit ?? ''}
                  </span>
                </div>
                <div
                  className="h-2 w-full overflow-hidden rounded-full"
                  style={{ backgroundColor: 'var(--bg-elevated)' }}
                >
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: barFillColor(bar.tone),
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// Lightweight safe Markdown renderer (bold, inline code, bullet lists, paragraphs)
const renderInline = (text: string): React.ReactNode[] => {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="rounded px-1 py-0.5 font-mono text-[12px]"
          style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--ink-primary)' }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
};

export const SimpleMarkdown: React.FC<{ text: string }> = ({ text }) => {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (key: string) => {
    if (!listItems.length) return;
    blocks.push(
      <ul key={key} className="my-1.5 list-disc space-y-1 pl-5 text-sm">
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInline(item)}</li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(`list-${idx}`);
      return;
    }
    if (line.startsWith('- ') || line.startsWith('* ')) {
      listItems.push(line.slice(2));
      return;
    }
    flushList(`list-before-${idx}`);
    if (line.startsWith('### ')) {
      blocks.push(
        <h5 key={idx} className="mt-2 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
          {renderInline(line.slice(4))}
        </h5>,
      );
    } else if (line.startsWith('## ')) {
      blocks.push(
        <h4 key={idx} className="mt-2 text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
          {renderInline(line.slice(3))}
        </h4>,
      );
    } else {
      blocks.push(
        <p key={idx} className="text-sm leading-relaxed">
          {renderInline(line)}
        </p>,
      );
    }
  });
  flushList('list-end');

  return <div className="space-y-1.5">{blocks}</div>;
};
