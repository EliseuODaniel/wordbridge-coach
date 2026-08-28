import React from 'react';

import ChatCoachComposer from './ChatCoachComposer';
import ChatCoachHeader from './ChatCoachHeader';
import ChatCoachLoading from './ChatCoachLoading';
import ChatCoachMessagePane from './ChatCoachMessagePane';
import ChatHistoryDrawer from './ChatHistoryDrawer';
import { useChatCoachSession } from './useChatCoachSession';
import { LLMSettingsPanel } from './LLMSettingsPanel';
import AnalysisPanel from './AnalysisPanel';
import ConfirmDialog from './ConfirmDialog';
import ChatMissionPicker from './ChatMissionPicker';
import type { TrainingMode } from './trainingModes';
import { strings } from '../content/strings';

interface ChatCoachSessionProps {
  userId: string;
  onExit: () => void;
  onModeChange?: (mode: TrainingMode) => void;
}

const ChatCoachSession: React.FC<ChatCoachSessionProps> = ({ userId, onExit, onModeChange }) => {
  const {
    analysisDraftText,
    barScore,
    closeSettings,
    currentAssistantResponse,
    draftText,
    ghostSuggestion,
    handleDraftChange,
    handleExitClick,
    handleJumpToLatest,
    handleKeyDown,
    handleSendMessage,
    handleTranscribedDraft,
    intent,
    isLoading,
    isSettingsOpen,
    isHistoryOpen,
    isTurnPending,
    isStreaming,
    connectionState,
    sessionError,
    issues,
    messageListRef,
    messages,
    microTip,
    selfCheckPrompt,
    encouragement,
    openSettings,
    rewrite,
    showJumpToLatest,
    suggestedNextWords,
    lessonFrame,
    studentProfile,
    teacherAnalysis,
    textareaRef,
    title,
    conversationId,
    topic,
    openHistory,
    closeHistory,
    handleSwitchConversation,
    handleNewConversation,
    handleStartMission,
    handleRetryConnection,
  } = useChatCoachSession(userId, onExit);

  const [pendingMode, setPendingMode] = React.useState<TrainingMode | null>(null);
  const [isMissionPickerOpen, setIsMissionPickerOpen] = React.useState(false);

  const handleModeChangeWithDraftCheck = (mode: TrainingMode) => {
    if (draftText.trim() && onModeChange) {
      setPendingMode(mode);
    } else if (onModeChange) {
      onModeChange(mode);
    }
  };

  if (isLoading) {
    return <ChatCoachLoading />;
  }

  const renderAnalysis = () => (
    <AnalysisPanel
      draftText={analysisDraftText}
      issues={issues}
      micro_tip={microTip}
      self_check_prompt={selfCheckPrompt}
      encouragement={encouragement}
      suggested_next_words={suggestedNextWords}
      topic={topic}
      intent={intent}
      rewrite={rewrite}
      lessonFrame={lessonFrame}
      studentProfile={studentProfile}
      teacherAnalysis={teacherAnalysis}
    />
  );

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-gray-900">
      <ChatCoachHeader
        title={title}
        onOpenSettings={openSettings}
        onOpenHistory={openHistory}
        onOpenMissions={() => setIsMissionPickerOpen(true)}
        onExit={handleExitClick}
        onModeChange={handleModeChangeWithDraftCheck}
      />

      {sessionError && (
        <div role="alert" className="flex items-center justify-between gap-3 border-b border-amber-400/20 bg-amber-400/10 px-4 py-2 text-sm text-amber-100">
          <span>{sessionError}</span>
          <button type="button" onClick={handleRetryConnection} className="btn btn-secondary min-h-8 shrink-0 px-3 text-xs">
            {strings.connection.reconnect}
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-hidden px-2 pb-2 pt-1 sm:px-3 sm:pb-3">
        <div
          className="adaptive-frame-chat grid h-full min-h-0 grid-cols-1 overflow-hidden rounded-2xl border border-white/[0.07] bg-gray-950/20 shadow-panel lg:grid-cols-[minmax(0,1fr)_clamp(22rem,28vw,28rem)]"
          data-testid="chat-coach-layout"
        >
          <div className="relative flex min-h-0 min-w-0 flex-col" data-testid="chat-coach-conversation">
            <ChatCoachMessagePane
              conversationId={conversationId}
              messages={messages}
              isStreaming={isStreaming}
              currentAssistantResponse={currentAssistantResponse}
              showJumpToLatest={showJumpToLatest}
              messageListRef={messageListRef}
              onJumpToLatest={handleJumpToLatest}
              language={typeof studentProfile?.target_language_code === 'string' ? studentProfile.target_language_code : 'en'}
            />

            <details className="mx-3 mb-2 rounded-xl border border-white/[0.07] bg-gray-800/80 lg:hidden" open={issues.length > 0 || Boolean(teacherAnalysis)}>
              <summary className="flex cursor-pointer items-center justify-between px-3 py-2.5 text-xs font-semibold text-gray-300">
                <span>Feedback de escrita</span>
                {(issues.length > 0 || teacherAnalysis) && (
                  <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-xs text-amber-200">
                    {issues.length > 0 ? `${issues.length} ajustes` : 'análise disponível'}
                  </span>
                )}
              </summary>
              <div className="max-h-[45vh] overflow-y-auto border-t border-white/[0.07] p-3">{renderAnalysis()}</div>
            </details>

            <ChatCoachComposer
              barScore={barScore}
              draftText={draftText}
              ghostSuggestion={ghostSuggestion}
              isStreaming={isStreaming}
              isTurnPending={isTurnPending}
              connectionState={connectionState}
              textareaRef={textareaRef}
              onDraftChange={handleDraftChange}
              onKeyDown={handleKeyDown}
              onSendMessage={handleSendMessage}
              onVoiceTranscript={handleTranscribedDraft}
            />
          </div>

          <aside
            className="hidden min-h-0 min-w-0 overflow-x-hidden overflow-y-auto border-l border-white/[0.07] bg-gray-800/65 p-3 backdrop-blur-xl lg:block"
            data-testid="chat-coach-feedback"
          >
            {renderAnalysis()}
          </aside>
        </div>
      </div>

      <LLMSettingsPanel
        userId={userId}
        isOpen={isSettingsOpen}
        onClose={closeSettings}
        onSaved={handleRetryConnection}
      />

      <ChatHistoryDrawer
        userId={userId}
        isOpen={isHistoryOpen}
        currentConversationId={conversationId}
        onClose={closeHistory}
        onSelect={handleSwitchConversation}
        onNewConversation={handleNewConversation}
      />

      <ChatMissionPicker
        isOpen={isMissionPickerOpen}
        onClose={() => setIsMissionPickerOpen(false)}
        onSelect={handleStartMission}
      />

      <ConfirmDialog
        isOpen={pendingMode !== null}
        title={strings.session.chat.draftDiscardTitle}
        message={strings.session.chat.draftDiscardBody}
        confirmText="Sair"
        cancelText="Continuar escrevendo"
        variant="danger"
        onConfirm={() => {
          if (pendingMode && onModeChange) onModeChange(pendingMode);
          setPendingMode(null);
        }}
        onCancel={() => setPendingMode(null)}
      />
    </div>
  );
};

export default ChatCoachSession;
