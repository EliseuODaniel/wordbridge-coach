import React from 'react';

const ChatCoachLoading: React.FC = () => (
  <div className="flex min-h-screen items-center justify-center bg-gray-900" role="status" aria-live="polite" aria-label="Carregando Chat Coach">
    <div className="text-center">
      <div className="mx-auto mb-4 size-11 animate-spin rounded-full border-2 border-white/10 border-t-primary-400" aria-hidden="true" />
      <p className="text-sm text-gray-400">Preparando o Chat Coach…</p>
      <span className="sr-only">Carregando o Chat Coach</span>
    </div>
  </div>
);

export default ChatCoachLoading;
