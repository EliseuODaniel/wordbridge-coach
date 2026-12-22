import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  GraduationCap,
  Home,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  Sparkles,
} from 'lucide-react';
import type { AppView, Profile } from '../types/contracts';
import type { PaletteId } from '../theme/palettes';
import { ThemePopover } from './ThemePopover';

interface AppShellProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  activeProfile: Profile | null;
  onOpenProfileModal: () => void;
  onOpenAssistant: () => void;
  assistantOpen?: boolean;
  assistantExpanded?: boolean;
  assistantPanel?: React.ReactNode;
  palette: PaletteId;
  onSelectPalette: (id: PaletteId) => void;
  reduceMotion: boolean;
  onToggleReduceMotion: (next: boolean) => void;
  dueBadge?: number;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: AppView;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'today', label: 'Hoje', shortLabel: 'Hoje', icon: Home },
  { id: 'study', label: 'Estudar', shortLabel: 'Estudar', icon: GraduationCap },
  { id: 'reader', label: 'Ler & Minerar', shortLabel: 'Ler', icon: BookOpen },
  { id: 'speak', label: 'Falar & Conversar', shortLabel: 'Falar', icon: Mic },
  { id: 'progress', label: 'Progresso & Currículo', shortLabel: 'Progresso', icon: BarChart3 },
];

export const AppShell: React.FC<AppShellProps> = ({
  activeView,
  onSelectView,
  activeProfile,
  onOpenProfileModal,
  onOpenAssistant,
  assistantOpen = false,
  assistantExpanded = false,
  assistantPanel,
  palette,
  onSelectPalette,
  reduceMotion,
  onToggleReduceMotion,
  dueBadge,
  children,
}) => {
  const [railExpanded, setRailExpanded] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.innerWidth >= 1440;
  });
  const [headerHiddenMobile, setHeaderHiddenMobile] = useState(false);
  const lastScrollY = useRef(0);

  // Scroll-aware mobile header
  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      if (y > 64 && y > lastScrollY.current + 6) {
        setHeaderHiddenMobile(true);
      } else if (y < lastScrollY.current - 6 || y <= 32) {
        setHeaderHiddenMobile(false);
      }
      lastScrollY.current = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Global Ctrl+K / Cmd+K shortcut for Assistant Dock
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        onOpenAssistant();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onOpenAssistant]);

  const activeNavMeta = NAV_ITEMS.find((item) => item.id === activeView) ?? NAV_ITEMS[0];
  const initials = activeProfile ? activeProfile.name.slice(0, 2).toUpperCase() : 'WB';

  return (
    <div
      className="flex min-h-dvh w-full"
      style={{ backgroundColor: 'var(--bg-page)', color: 'var(--ink-primary)' }}
    >
      {/* Desktop Left Slim Rail (collapsible on <1440px) */}
      <aside
        aria-label="Navegação principal"
        className={`sticky top-0 hidden h-dvh shrink-0 flex-col border-r transition-[width] duration-200 lg:flex ${
          railExpanded ? 'w-56' : 'w-16'
        }`}
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div
          className="flex h-14 items-center justify-between border-b px-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={() => onSelectView('today')}
            className="flex items-center gap-2.5 overflow-hidden text-left"
            aria-label="WordBridge Coach — Início"
          >
            <img
              src="/wordbridge-mark.svg"
              alt=""
              className="h-7 w-7 shrink-0 rounded-lg"
            />
            {railExpanded && (
              <span className="truncate text-sm font-semibold tracking-tight">
                WordBridge
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setRailExpanded((prev) => !prev)}
            aria-label={railExpanded ? 'Recolher barra lateral' : 'Expandir barra lateral'}
            className="rounded-lg p-1.5"
            style={{ color: 'var(--ink-muted)' }}
          >
            {railExpanded ? (
              <PanelLeftClose className="h-4 w-4" />
            ) : (
              <PanelLeftOpen className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-2">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                aria-current={active ? 'page' : undefined}
                title={railExpanded ? undefined : item.label}
                className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-sm font-medium transition-colors"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--ink-secondary)',
                }}
              >
                <Icon className="h-5 w-5 shrink-0" />
                {railExpanded && <span className="truncate">{item.label}</span>}
                {railExpanded && item.id === 'study' && typeof dueBadge === 'number' && dueBadge > 0 && (
                  <span
                    className="ml-auto rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    {dueBadge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t p-2" style={{ borderColor: 'var(--border-subtle)' }}>
          <button
            type="button"
            onClick={onOpenAssistant}
            aria-pressed={assistantOpen}
            title="Assistente (Ctrl+K)"
            className="flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-sm font-medium transition-colors"
            style={{
              backgroundColor: assistantOpen ? 'var(--accent-soft)' : 'var(--bg-elevated)',
              borderColor: assistantOpen ? 'var(--accent)' : 'var(--border-subtle)',
              color: assistantOpen ? 'var(--accent)' : 'var(--ink-primary)',
            }}
          >
            <Sparkles className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
            {railExpanded && (
              <>
                <span className="truncate">Assistente</span>
                <kbd
                  className="ml-auto rounded px-1.5 py-0.5 font-mono text-[10px]"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    color: 'var(--ink-muted)',
                  }}
                >
                  Ctrl+K
                </kbd>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Right-of-rail workspace: Main Column + Docked Assistant Split Pane */}
      <div className="flex min-w-0 flex-1">
        {/* Main Column */}
        <div
          className={`${
            assistantOpen ? (assistantExpanded ? 'hidden' : 'hidden lg:flex') : 'flex'
          } min-w-0 flex-1 flex-col`}
        >
          {/* Scroll-Aware Top Bar */}
          <header
            className={`sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b px-3 transition-transform duration-200 sm:px-5 lg:translate-y-0 ${
              headerHiddenMobile ? '-translate-y-full' : 'translate-y-0'
            }`}
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {/* Stable Top-Left Brand + Mode Anchor */}
            <div className="flex min-w-0 items-center gap-2.5">
              <img
                src="/wordbridge-mark.svg"
                alt=""
                className="h-7 w-7 shrink-0 rounded-lg lg:hidden"
              />
              <div className="flex min-w-0 items-baseline gap-2">
                <span className="text-sm font-semibold tracking-tight lg:hidden">
                  WordBridge
                </span>
                <span
                  className="hidden text-xs lg:inline"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  WordBridge Coach
                </span>
                <span style={{ color: 'var(--border-strong)' }}>/</span>
                <h1 className="truncate text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
                  {activeNavMeta.label}
                </h1>
              </div>
            </div>

            {/* Right Utilities: Assistant, Palette Aa, Profile Avatar */}
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={onOpenAssistant}
                aria-pressed={assistantOpen}
                aria-label="Abrir Assistente (Ctrl+K)"
                className="flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-sm font-medium transition-colors"
                style={{
                  backgroundColor: assistantOpen ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                  borderColor: assistantOpen ? 'var(--accent)' : 'var(--border-subtle)',
                  color: assistantOpen ? 'var(--accent)' : 'var(--ink-primary)',
                }}
              >
                <Sparkles className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                <span className="hidden sm:inline">Assistente</span>
                <kbd
                  className="hidden rounded px-1 py-0.5 font-mono text-[10px] md:inline"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    color: 'var(--ink-muted)',
                  }}
                >
                  Ctrl+K
                </kbd>
              </button>

              <ThemePopover
                palette={palette}
                onSelectPalette={onSelectPalette}
                reduceMotion={reduceMotion}
                onToggleReduceMotion={onToggleReduceMotion}
              />

              <button
                type="button"
                onClick={onOpenProfileModal}
                aria-label={`Perfil ativo: ${activeProfile?.name ?? 'Selecionar perfil'}`}
                className="flex h-9 items-center gap-2 rounded-xl border px-2 text-sm font-medium transition-colors"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--ink-primary)',
                }}
              >
                <span
                  className="flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  {initials}
                </span>
                <span className="hidden max-w-24 truncate text-xs sm:inline">
                  {activeProfile?.name ?? 'Perfil'}
                </span>
              </button>
            </div>
          </header>

          {/* Scrollable Workspace Content */}
          <main className="mx-auto w-full max-w-5xl flex-1 px-3.5 pb-24 pt-4 sm:px-6 sm:pt-6 lg:pb-10">
            {children}
          </main>
        </div>

        {/* Docked Right Assistant Split Pane (or Full Workspace Minus Left Rail when Expanded) */}
        {assistantOpen && assistantPanel}
      </div>

      {/* Mobile Fixed Bottom Nav (< lg) */}
      <nav
        aria-label="Navegação inferior"
        className="fixed inset-x-0 bottom-0 z-30 flex items-stretch border-t pb-[env(safe-area-inset-bottom)] lg:hidden"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectView(item.id)}
              aria-current={active ? 'page' : undefined}
              className="flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium"
              style={{
                color: active ? 'var(--accent)' : 'var(--ink-muted)',
              }}
            >
              <Icon className="h-5 w-5" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
