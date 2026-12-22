import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AppShell } from './AppShell';
import { AssistantDock } from './AssistantDock';
import { api } from '../services/api';

describe('AssistantDock — provider/mode switching & Offline Demo proposal flow', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('switches between Conversa and Agente (MCP), selects Offline Demo, renders wb-visual and approves proposal', async () => {
    vi.spyOn(api, 'getAssistantCapabilities').mockResolvedValue({
      available: false,
      provider: 'offline-demo',
      base_url: '',
      model: 'offline-demo',
      mcp_tools_enabled: true,
      deterministic_fallback: true,
    });

    const onProposalApplied = vi.fn();
    render(
      <AssistantDock
        open={true}
        onClose={vi.fn()}
        profileId="prof-1"
        context={{ view: 'today', label: 'Hoje' }}
        onProposalApplied={onProposalApplied}
      />,
    );

    // Switch mode to Agente (MCP)
    const agentTab = screen.getByRole('tab', { name: /Agente \(MCP\)/i });
    fireEvent.click(agentTab);
    expect(agentTab.getAttribute('aria-selected')).toBe('true');

    // Switch provider to Offline Demo
    const providerSelect = screen.getByLabelText(/Provedor do assistente/i);
    fireEvent.change(providerSelect, { target: { value: 'offline-demo' } });

    // Send a prompt
    const input = screen.getByPlaceholderText(/Peça uma missão/i);
    fireEvent.change(input, { target: { value: 'Monte uma sessão de 10 minutos' } });
    fireEvent.click(screen.getByRole('button', { name: /Enviar mensagem/i }));

    // Visual block and proposal card render
    expect(await screen.findByTestId('wb-visual-steps')).toBeTruthy();
    const approveBtn = await screen.findByRole('button', { name: /Aprovar e aplicar/i });
    fireEvent.click(approveBtn);

    expect(screen.getByText('Aprovada e aplicada')).toBeTruthy();
    expect(onProposalApplied).toHaveBeenCalledTimes(1);
  });

  it('forwards selected provider (codex) to sendAssistantTurn and closes on Escape', async () => {
    vi.spyOn(api, 'getAssistantCapabilities').mockResolvedValue({
      available: true,
      provider: 'agy',
      base_url: '',
      model: 'gemini',
      mcp_tools_enabled: true,
      deterministic_fallback: true,
    });
    vi.spyOn(api, 'createAssistantThread').mockResolvedValue({
      id: 'thr-codex',
      profile_id: 'prof-1',
      title: 'Sessão · Hoje',
      created_at: '2026-12-22T00:00:00Z',
      updated_at: '2026-12-22T00:00:00Z',
    });
    const turnSpy = vi.spyOn(api, 'sendAssistantTurn').mockResolvedValue({
      user_message: {
        id: 'm1',
        role: 'user',
        content: 'Olá',
        created_at: '2026-12-22T00:00:00Z',
      },
      assistant_message: {
        id: 'm2',
        role: 'assistant',
        content: 'Resposta do Codex',
        created_at: '2026-12-22T00:00:00Z',
      },
      proposals: [],
    });

    const onClose = vi.fn();
    render(
      <AssistantDock
        open={true}
        onClose={onClose}
        profileId="prof-1"
        context={{ view: 'today', label: 'Hoje' }}
      />,
    );

    const providerSelect = screen.getByLabelText(/Provedor do assistente/i);
    fireEvent.change(providerSelect, { target: { value: 'codex-chatgpt' } });

    const input = screen.getByPlaceholderText(/Pergunte sobre uma palavra/i);
    fireEvent.change(input, { target: { value: 'Olá' } });
    fireEvent.click(screen.getByRole('button', { name: /Enviar mensagem/i }));

    expect(await screen.findByText('Resposta do Codex')).toBeTruthy();
    expect(turnSpy).toHaveBeenCalledWith('thr-codex', {
      content: 'Olá',
      mode: 'coach',
      provider: 'codex',
    });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders as docked right split-pane (non-modal) and toggles expand to full workspace minus left nav', () => {
    vi.spyOn(api, 'getAssistantCapabilities').mockResolvedValue({
      available: false,
      provider: 'offline-demo',
      base_url: '',
      model: 'offline-demo',
      mcp_tools_enabled: true,
      deterministic_fallback: true,
    });

    const onToggleExpand = vi.fn();
    const { rerender } = render(
      <AppShell
        activeView="today"
        onSelectView={vi.fn()}
        activeProfile={null}
        onOpenProfileModal={vi.fn()}
        onOpenAssistant={vi.fn()}
        assistantOpen={true}
        assistantExpanded={false}
        assistantPanel={
          <AssistantDock
            open={true}
            expanded={false}
            onToggleExpand={onToggleExpand}
            onClose={vi.fn()}
            profileId="prof-1"
            context={{ view: 'today', label: 'Hoje' }}
          />
        }
        palette="parchment"
        onSelectPalette={vi.fn()}
        reduceMotion={false}
        onToggleReduceMotion={vi.fn()}
      >
        <div data-testid="main-workspace-content">Conteúdo principal</div>
      </AppShell>,
    );

    // Must be docked complementary pane, never a floating modal dialog
    expect(screen.queryByRole('dialog')).toBeNull();
    const dock = screen.getByTestId('assistant-dock');
    expect(dock.getAttribute('role')).toBe('complementary');
    expect(dock.getAttribute('data-expanded')).toBe('false');
    expect(screen.getByRole('complementary', { name: /Navegação principal/i })).toBeTruthy();

    // Main column stays visible on desktop (lg:flex) when docked, and hidden everywhere (no lg:flex) when expanded
    const mainEl = screen.getByRole('main');
    expect(mainEl.parentElement?.className).toContain('lg:flex');

    // Clicking expand triggers onToggleExpand
    fireEvent.click(screen.getByRole('button', { name: /Expandir Assistente/i }));
    expect(onToggleExpand).toHaveBeenCalledTimes(1);

    // When expanded, left nav stays visible, main column is hidden, and assistant fills remaining width
    rerender(
      <AppShell
        activeView="today"
        onSelectView={vi.fn()}
        activeProfile={null}
        onOpenProfileModal={vi.fn()}
        onOpenAssistant={vi.fn()}
        assistantOpen={true}
        assistantExpanded={true}
        assistantPanel={
          <AssistantDock
            open={true}
            expanded={true}
            onToggleExpand={onToggleExpand}
            onClose={vi.fn()}
            profileId="prof-1"
            context={{ view: 'today', label: 'Hoje' }}
          />
        }
        palette="parchment"
        onSelectPalette={vi.fn()}
        reduceMotion={false}
        onToggleReduceMotion={vi.fn()}
      >
        <div data-testid="main-workspace-content">Conteúdo principal</div>
      </AppShell>,
    );

    expect(screen.getByTestId('assistant-dock').getAttribute('data-expanded')).toBe('true');
    expect(screen.getByRole('complementary', { name: /Navegação principal/i })).toBeTruthy();
    expect(screen.getByRole('main').parentElement?.className).toContain('hidden');
    expect(screen.getByRole('button', { name: /Restaurar painel lateral/i })).toBeTruthy();
  });
});
