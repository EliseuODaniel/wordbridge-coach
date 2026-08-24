/**
 * ErrorState — estado de erro reutilizável com retry opcional.
 *
 * Uso:
 * ```tsx
 * <ErrorState
 *   title="Não foi possível carregar a atividade"
 *   description={errorMessage}
 *   actionLabel="Tentar novamente"
 *   onRetry={handleRetry}
 * />
 * ```
 */
import React from 'react';

interface ErrorStateProps {
  title?: string;
  description?: string;
  actionLabel?: string;
  onRetry?: () => void;
  className?: string;
}

const ErrorState: React.FC<ErrorStateProps> = ({
  title = 'Algo deu errado',
  description,
  actionLabel = 'Tentar novamente',
  onRetry,
  className = '',
}) => (
  <div
    role="alert"
    aria-live="assertive"
    className={`surface-panel flex flex-col items-center px-6 py-10 text-center ${className}`}
  >
    <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-red-400/10 text-xl font-bold text-red-200" aria-hidden="true">
      !
    </div>
    <h3 className="text-lg font-semibold text-white">{title}</h3>
    {description && <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-gray-400">{description}</p>}
    {onRetry && (
      <button type="button" onClick={onRetry} className="btn btn-primary mt-6">
        {actionLabel}
      </button>
    )}
  </div>
);

export default ErrorState;
