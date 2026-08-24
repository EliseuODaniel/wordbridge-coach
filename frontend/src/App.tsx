/** Main App Component */

import { useCallback, useEffect, useState } from 'react';
import StudySession from './components/StudySession';
import LingvistSession from './components/LingvistSession';
import ChatCoachSession from './components/ChatCoachSession';
import UserSelection from './components/UserSelection';
import ConnectionBanner from './components/ConnectionBanner';
import type { TrainingMode } from './components/trainingModes';
import { healthApi } from './services/apiHealth';
import './index.css';

function getInitialTrainingMode(): TrainingMode {
  const params = new URLSearchParams(window.location.search);
  const modeParam = params.get('mode');
  if (modeParam === 'lingvist' || modeParam === 'spec4' || modeParam === 'chat') {
    return modeParam;
  }

  const savedMode = localStorage.getItem('preferredTrainingMode');
  if (savedMode === 'lingvist' || savedMode === 'spec4' || savedMode === 'chat') {
    return savedMode;
  }

  return 'spec4';
}

function App() {
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [trainingMode, setTrainingMode] = useState<TrainingMode>(getInitialTrainingMode);
  const [apiOffline, setApiOffline] = useState(false);

  const checkHealth = useCallback(async () => {
    try {
      await healthApi.checkHealth();
      setApiOffline(false);
    } catch {
      setApiOffline(true);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch de saúde na montagem; setState é assíncrono
    checkHealth();
  }, [checkHealth]);

  const handleUserSelected = (userId: string) => {
    try { localStorage.setItem('wb-last-user-id', userId); } catch { /* armazenamento indisponível */ }
    setSelectedUserId(userId);
  };

  const handleExit = () => {
    setSelectedUserId(null);
  };

  const handleModeSelect = (mode: TrainingMode) => {
    localStorage.setItem('preferredTrainingMode', mode);
    setTrainingMode(mode);
  };

  return (
    <div className="App app-frame">
      <ConnectionBanner hasError={apiOffline} onRetry={checkHealth} />
      {!selectedUserId ? (
        <UserSelection
          onUserSelected={handleUserSelected}
          onModeSelect={handleModeSelect}
          selectedMode={trainingMode}
        />
      ) : trainingMode === 'lingvist' ? (
        <LingvistSession
          userId={selectedUserId}
          onExit={handleExit}
          onModeChange={handleModeSelect}
        />
      ) : trainingMode === 'chat' ? (
        <ChatCoachSession
          userId={selectedUserId}
          onExit={handleExit}
          onModeChange={handleModeSelect}
        />
      ) : (
        <StudySession
          userId={selectedUserId}
          onModeChange={handleModeSelect}
          onExit={handleExit}
        />
      )}
    </div>
  );
}

export default App;
