import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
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
});
