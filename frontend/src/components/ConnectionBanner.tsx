/** Banner discreto de conexão — mostra apenas quando a API falha. */
import React from 'react';

interface ConnectionBannerProps {
  hasError: boolean;
  onRetry: () => void;
}

const ConnectionBanner: React.FC<ConnectionBannerProps> = ({ hasError, onRetry }) => {
  if (!hasError) return null;

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="flex items-center justify-between gap-3 border-b border-amber-400/20 bg-amber-400/10 px-4 py-2.5 text-sm text-amber-100"
    >
      <span className="flex items-center gap-2">
        <span className="inline-flex size-2 shrink-0 rounded-full bg-amber-400" aria-hidden="true" />
        Sem conexão com o servidor. Verifique se o backend está no ar.
      </span>
      <button type="button" onClick={onRetry} className="btn btn-secondary min-h-8 shrink-0 px-3 text-xs">
        Reconectar
      </button>
    </div>
  );
};

export default ConnectionBanner;
