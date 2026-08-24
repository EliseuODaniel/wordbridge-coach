/**
 * EmptyState — estado vazio reutilizável.
 *
 * Uso:
 * ```tsx
 * <EmptyState
 *   title="Nenhuma conversa ainda"
 *   description="Inicie uma conversa para ver seu histórico aqui."
 *   actionLabel="Nova conversa"
 *   onAction={() => startNew()}
 * />
 * ```
 */
import React from 'react';

interface EmptyStateProps {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  actionLabel,
  onAction,
  className = '',
}) => (
  <div className={`surface-panel flex flex-col items-center px-6 py-12 text-center ${className}`}>
    <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-white/[0.06] text-xl text-gray-400" aria-hidden="true">
      ○
    </div>
    <h3 className="text-base font-semibold text-white">{title}</h3>
    {description && <p className="mt-2 max-w-md text-sm leading-6 text-gray-400">{description}</p>}
    {actionLabel && onAction && (
      <button type="button" onClick={onAction} className="btn btn-primary mt-6">
        {actionLabel}
      </button>
    )}
  </div>
);

export default EmptyState;
