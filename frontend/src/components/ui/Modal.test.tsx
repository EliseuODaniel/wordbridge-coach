// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Modal from './Modal';

describe('Modal', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"><button id="launcher">Abrir</button></div>';
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('locks background interaction, traps focus, closes by Escape and restores focus', async () => {
    const onClose = vi.fn();
    const launcher = document.getElementById('launcher') as HTMLButtonElement;
    launcher.focus();
    const { rerender } = render(
      <Modal isOpen onClose={onClose} title="Preferências">
        <button type="button">Salvar</button>
      </Modal>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Preferências' });
    const closeButton = screen.getByRole('button', { name: 'Fechar' });
    const saveButton = screen.getByRole('button', { name: 'Salvar' });
    await waitFor(() => expect(document.activeElement).toBe(closeButton));
    expect(document.getElementById('root')?.inert).toBe(true);
    expect(document.body.style.overflow).toBe('hidden');

    saveButton.focus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(closeButton);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <Modal isOpen={false} onClose={onClose} title="Preferências">
        <button type="button">Salvar</button>
      </Modal>,
    );
    expect(document.getElementById('root')?.inert).toBe(false);
    expect(document.body.style.overflow).toBe('');
    expect(document.activeElement).toBe(launcher);
  });

  it('keeps a non-dismissable dialog open on overlay clicks', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Modal isOpen onClose={onClose} title="Confirmação" closeOnOverlayClick={false}>
        <p>Revise antes de continuar.</p>
      </Modal>,
    );

    await user.click(screen.getByRole('dialog').parentElement as HTMLElement);

    expect(onClose).not.toHaveBeenCalled();
  });
});
