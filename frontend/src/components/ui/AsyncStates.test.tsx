// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import LoadingState from './LoadingState';

describe('async UI states', () => {
  it('announces loading and errors with the appropriate live semantics', () => {
    render(
      <>
        <LoadingState label="Carregando atividade" />
        <ErrorState title="Falha de rede" description="Tente novamente." />
      </>,
    );

    expect(screen.getByRole('status').textContent).toContain('Carregando atividade');
    expect(screen.getByRole('alert').textContent).toContain('Falha de rede');
  });

  it('only exposes empty and error actions when callbacks exist', async () => {
    const user = userEvent.setup();
    const onEmptyAction = vi.fn();
    const onRetry = vi.fn();
    render(
      <>
        <EmptyState title="Sem conversas" actionLabel="Começar" onAction={onEmptyAction} />
        <ErrorState onRetry={onRetry} />
      </>,
    );

    await user.click(screen.getByRole('button', { name: 'Começar' }));
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(onEmptyAction).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
