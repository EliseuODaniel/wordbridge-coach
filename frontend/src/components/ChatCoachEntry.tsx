import { useEffect, useState } from 'react';

import { strings } from '../content/strings';
import { getApiErrorMessage } from '../services/apiErrors';
import { llmProfilesApi, type LLMProfileCatalog } from '../services/apiLlmProfiles';
import ChatCoachSession from './ChatCoachSession';
import type { TrainingMode } from './trainingModes';
import Modal from './ui/Modal';

interface ChatCoachEntryProps {
  userId: string;
  onExit: () => void;
  onModeChange?: (mode: TrainingMode) => void;
}

type GateState =
  | { status: 'checking' }
  | { status: 'ready' }
  | { status: 'consent'; catalog: LLMProfileCatalog }
  | { status: 'error'; message: string };

function consentStorageKey(userId: string, policyVersion: string): string {
  return `wb-cloud-consent:${policyVersion}:${userId}`;
}

const ChatCoachEntry = ({ userId, onExit, onModeChange }: ChatCoachEntryProps) => {
  const [gate, setGate] = useState<GateState>({ status: 'checking' });

  useEffect(() => {
    let cancelled = false;
    void llmProfilesApi.getProfiles(userId).then((catalog) => {
      if (cancelled) return;
      const policyVersion = catalog.consent_policy_version;
      if (!catalog.requires_external_data_consent || !policyVersion) {
        setGate({ status: 'ready' });
        return;
      }
      try {
        if (localStorage.getItem(consentStorageKey(userId, policyVersion)) === 'accepted') {
          setGate({ status: 'ready' });
          return;
        }
      } catch {
        // Storage may be disabled; consent still works for this page load.
      }
      setGate({ status: 'consent', catalog });
    }).catch((error) => {
      if (!cancelled) {
        setGate({
          status: 'error',
          message: getApiErrorMessage(error, strings.session.chat.cloudConsentError),
        });
      }
    });
    return () => { cancelled = true; };
  }, [userId]);

  if (gate.status === 'ready') {
    return <ChatCoachSession userId={userId} onExit={onExit} onModeChange={onModeChange} />;
  }

  if (gate.status === 'error') {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-gray-900 p-6">
        <div className="surface-panel max-w-lg p-6 text-center" role="alert">
          <p className="text-sm text-red-100">{gate.message}</p>
          <button type="button" onClick={onExit} className="btn btn-secondary mt-4">
            {strings.session.chat.cloudConsentDecline}
          </button>
        </div>
      </main>
    );
  }

  if (gate.status === 'checking') {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-gray-900" role="status">
        <span className="size-8 animate-spin rounded-full border-2 border-white/10 border-t-primary-400" aria-hidden="true" />
        <span className="sr-only">Verificando política de dados…</span>
      </div>
    );
  }

  const { catalog } = gate;
  const policyVersion = catalog.consent_policy_version!;
  const accept = () => {
    try {
      localStorage.setItem(consentStorageKey(userId, policyVersion), 'accepted');
    } catch {
      // Consent remains valid for the current mounted session.
    }
    setGate({ status: 'ready' });
  };

  return (
    <main className="min-h-[100dvh] bg-gray-900">
      <Modal
        isOpen
        onClose={onExit}
        title={strings.session.chat.cloudConsentTitle}
        closeOnOverlayClick={false}
      >
        <div className="space-y-4 text-sm leading-6 text-gray-300">
          <p>{strings.session.chat.cloudConsentIntro}</p>
          <div className="rounded-xl border border-amber-400/20 bg-amber-400/10 p-4">
            <p>{strings.session.chat.cloudConsentSent}</p>
            <p className="mt-2">{strings.session.chat.cloudConsentLocal}</p>
          </div>
          <p className="text-xs text-gray-400">
            {strings.session.chat.cloudConsentProvider(catalog.runtime_provider)}
          </p>
          <div className="flex flex-col-reverse gap-2 border-t border-white/[0.07] pt-4 sm:flex-row sm:justify-end">
            <button type="button" onClick={onExit} className="btn btn-secondary">
              {strings.session.chat.cloudConsentDecline}
            </button>
            <button type="button" onClick={accept} className="btn btn-primary" data-testid="cloud-chat-consent-accept">
              {strings.session.chat.cloudConsentAccept}
            </button>
          </div>
        </div>
      </Modal>
    </main>
  );
};

export default ChatCoachEntry;
