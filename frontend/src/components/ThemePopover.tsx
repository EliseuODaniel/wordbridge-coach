import React, { useEffect, useRef, useState } from 'react';
import { Check, Moon, Sun, Sparkles } from 'lucide-react';
import { PALETTES, type PaletteId } from '../theme/palettes';

interface ThemePopoverProps {
  palette: PaletteId;
  onSelectPalette: (id: PaletteId) => void;
  reduceMotion: boolean;
  onToggleReduceMotion: (next: boolean) => void;
}

export const ThemePopover: React.FC<ThemePopoverProps> = ({
  palette,
  onSelectPalette,
  reduceMotion,
  onToggleReduceMotion,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const lightPalettes = PALETTES.filter((p) => p.group === 'light');
  const darkPalettes = PALETTES.filter((p) => p.group === 'dark');

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Aparência e paleta de cores"
        className="flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-sm font-medium transition-colors"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--ink-primary)',
        }}
      >
        <span className="font-reading text-base leading-none">Aa</span>
        <span className="hidden text-xs sm:inline" style={{ color: 'var(--ink-muted)' }}>
          Paleta
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Selecionar paleta de leitura"
          className="absolute right-0 top-11 z-50 w-72 rounded-2xl border p-3.5 shadow-lg"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
            <Sun className="h-3.5 w-3.5" />
            <span>Claro</span>
          </div>
          <div className="space-y-1.5">
            {lightPalettes.map((item) => {
              const active = palette === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectPalette(item.id)}
                  aria-pressed={active}
                  className="flex w-full items-center gap-3 rounded-xl border px-2.5 py-2 text-left transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                    borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                  }}
                >
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                    style={{
                      backgroundColor: item.swatchBg,
                      borderColor: item.swatchAccent,
                      color: item.swatchInk,
                    }}
                  >
                    <span className="font-reading text-xs font-semibold">Aa</span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium" style={{ color: 'var(--ink-primary)' }}>
                      {item.label}
                    </div>
                    <div className="truncate text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      {item.description}
                    </div>
                  </div>
                  {active && <Check className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />}
                </button>
              );
            })}
          </div>

          <div className="mb-2 mt-3.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
            <Moon className="h-3.5 w-3.5" />
            <span>Escuro</span>
          </div>
          <div className="space-y-1.5">
            {darkPalettes.map((item) => {
              const active = palette === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectPalette(item.id)}
                  aria-pressed={active}
                  className="flex w-full items-center gap-3 rounded-xl border px-2.5 py-2 text-left transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                    borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                  }}
                >
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                    style={{
                      backgroundColor: item.swatchBg,
                      borderColor: item.swatchAccent,
                      color: item.swatchInk,
                    }}
                  >
                    <span className="font-reading text-xs font-semibold">Aa</span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium" style={{ color: 'var(--ink-primary)' }}>
                      {item.label}
                    </div>
                    <div className="truncate text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      {item.description}
                    </div>
                  </div>
                  {active && <Check className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />}
                </button>
              );
            })}
          </div>

          <div
            className="mt-3.5 flex items-center justify-between border-t pt-3"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
              <Sparkles className="h-3.5 w-3.5" />
              Reduzir animações
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={reduceMotion}
              onClick={() => onToggleReduceMotion(!reduceMotion)}
              className="relative inline-flex h-5 w-9 items-center rounded-full transition-colors"
              style={{
                backgroundColor: reduceMotion ? 'var(--accent)' : 'var(--border-strong)',
              }}
            >
              <span
                className="inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform"
                style={{
                  transform: reduceMotion ? 'translateX(18px)' : 'translateX(3px)',
                }}
              />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
