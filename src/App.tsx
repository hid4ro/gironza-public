import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, AlertCircle, X } from 'lucide-react';
import { useConsentPending } from './ai/consent';
import { useApiKey } from './hooks/useApiKey';
import { useDebateState } from './hooks/useDebateState';
import { useParticipants } from './hooks/useParticipants';
import { useDebateActions } from './hooks/useDebateActions';
import { useUserSpeak } from './hooks/useUserSpeak';
import { useOnAirQueue } from './hooks/useOnAirQueue';
import { useSettled } from './hooks/useSettled';
import { useBackLayer } from './hooks/useBackLayer';
import { cutsAtOnce } from './onAirQueue';
import { ConsentDialog } from './components/ConsentDialog';
import { SettingsModal } from './components/SettingsModal';
import { HistoryModal } from './components/HistoryModal';
import { SavedParticipantsModal } from './components/SavedParticipantsModal';
import { SetupPanel } from './components/SetupPanel';
import { DebateHeader } from './components/DebateHeader';
import { MessageList } from './components/MessageList';
import { UserInputBar } from './components/UserInputBar';
import { Tutorial } from './components/Tutorial';
import { ProfileModal } from './components/ProfileModal';
import { Participant } from './types';
import { speakerSlots } from './speakers';

export default function App() {
  const [isSettingUp, setIsSettingUp] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [selectedProfile, setSelectedProfile] = useState<Participant | null>(null);

  const {
    setHasApiKey,
    showSettings, setShowSettings, settingsSection,
    apiKeysList, setApiKeysList,
    activeKeyId, setActiveKeyId,
    newKeyName, setNewKeyName,
    newKeyValue, setNewKeyValue,
    getAI, openSettings,
  } = useApiKey();

  const {
    state, setState,
    isStateLoaded,
    savedParticipants, setSavedParticipants,
    showSavedParticipants, setShowSavedParticipants,
    stateRef,
  } = useDebateState();

  // Looks only: how far the monitor has got, so the debate never writes ahead of it.
  const onAirShownRef = useRef(0);

  const {
    generatingSpeakerId, debateLoopRef, isSuggestingTopic, isSuggestingUserRole, isSummarizing,
    suggestTopic, suggestUserRole, generateSummary, generateMidSummary,
    startDebate, stopDebate, resumeDebate, continueDebate, revealNextMessage,
    startNewDebate, cloneDebate,
    loadSession, deleteSession, saveToHistory, copySettingsFromSession,
  } = useDebateActions({ state, setState, getAI, setIsSettingUp, onAirShownRef });

  const {
    isInferring, isSuggestingOne, isSuggestingFour, isGeneratingAvatar,
    generateAvatar, handleAvatarUpload,
    addParticipant, removeParticipant, updateParticipant,
    saveParticipant, deleteSavedParticipant, addSavedParticipant,
    addAiSuggestedParticipant, generateFourParticipants, inferParticipantDetails,
  } = useParticipants({ state, setState, getAI, savedParticipants, setSavedParticipants, setShowSavedParticipants });

  const {
    userMessage, setUserMessage,
    isInputFocused, setIsInputFocused,
    isUserResponding,
    isGeneratingIdea,
    handleUserSpeak,
    generateInterventionIdea,
  } = useUserSpeak({ state, setState, stopDebate, resumeDebate, stateRef, getAI });

  // Looks only: the monitor shows each remark for its reading time and the log follows it;
  // a finished debate shows the whole record. Opening a debate never replays it.
  const onAir = useOnAirQueue(state.messages, state.readingSpeed, `${isStateLoaded}:${state.sessionId}:${isSettingUp}`);
  onAirShownRef.current = onAir.shown;
  // 終わったあとも、モニターに映った発言までしか記録に出さない（先の発言を見せない）
  const logCount = onAir.shown;
  // 考え中の表示（次のタリー・「次」の札・記録の考え中の行）は、0.8秒続いてから出す（ちらつき止め）
  const shownThinker = useSettled(generatingSpeakerId, 800, null);
  const thinkingRowWanted = ((state.isDebating && !state.isFinished) || isUserResponding) && !state.pendingMessage;
  const showThinkingRow = useSettled(thinkingRowWanted, 800, false);
  const unseenTurns = state.messages.slice(logCount).filter(message => !cutsAtOnce(message)).length;
  const remaining = Math.max(0, state.maxTurns - state.currentTurnIndex + unseenTurns);

  const consentPending = useConsentPending();
  const errorBannerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!state.error) return;
    if (isSettingUp) errorBannerRef.current?.scrollIntoView({ block: 'nearest' });
    const timer = window.setTimeout(() => setState(prev => ({ ...prev, error: undefined })), 12000);
    return () => window.clearTimeout(timer);
  }, [state.error, isSettingUp, setState]);

  useEffect(() => {
    if (consentPending || !(showSettings || showHistory || showSavedParticipants || selectedProfile)) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (showSettings) setShowSettings(false);
      else if (showHistory) setShowHistory(false);
      else if (showSavedParticipants) setShowSavedParticipants(false);
      else setSelectedProfile(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [consentPending, showSettings, showHistory, showSavedParticipants, selectedProfile, setShowSettings, setShowSavedParticipants]);

  const hasProgress = state.messages.length > 0;
  const stopDebateRef = useRef(stopDebate);
  stopDebateRef.current = stopDebate;
  const showSetupForTour = useCallback(() => {
    stopDebateRef.current();
    setShowSettings(false);
    setIsSettingUp(true);
  }, [setShowSettings]);

  // The phone's back button: closes the top dialog, then goes from the debate back to the setup screen.
  const leaveDebate = () => { stopDebate(); setIsSettingUp(true); };
  useBackLayer('debate', !isSettingUp, leaveDebate, hasProgress ? () => setIsSettingUp(false) : undefined);
  useBackLayer('profile', !!selectedProfile, () => setSelectedProfile(null));
  useBackLayer('history', showHistory, () => setShowHistory(false), () => setShowHistory(true));
  useBackLayer('saved', showSavedParticipants, () => setShowSavedParticipants(false), () => setShowSavedParticipants(true));
  useBackLayer('settings', showSettings, () => setShowSettings(false), () => openSettings());

  if (!isStateLoaded) return (
    <div className="min-h-[100dvh] flex items-center justify-center bg-paper">
      <RefreshCw size={32} className="animate-spin text-muted" />
    </div>
  );

  const errorBanner = state.error && (
    <div ref={errorBannerRef} className="w-full px-3 py-2 shrink-0">
      <div role="alert" className="mx-auto max-w-2xl bg-error-soft border border-error rounded-card py-2 pl-3 pr-1 flex items-start gap-3">
        <AlertCircle className="text-error shrink-0 mt-2.5" size={20} />
        <div className="flex-1 min-w-0 py-2 text-[0.9375rem] leading-relaxed text-error">
          {state.error}
          {state.error.includes('設定') && (
            <button className="block mt-1 underline font-bold"
              onClick={() => openSettings(state.error?.includes('AIの使い方') ? 'ai-usage' : 'api-keys')}>
              {state.error.includes('AIの使い方') ? 'AIの使い方を開く' : 'APIキー設定を開く'}
            </button>
          )}
        </div>
        <button
          onClick={() => setState(prev => ({ ...prev, error: undefined }))}
          aria-label="エラーを閉じる"
          className="icon-btn icon-btn-danger"
        >
          <X size={18} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="debate-app min-h-[100dvh] bg-paper text-ink relative">
      {isSettingUp ? (
        <>
          {errorBanner}
          <SetupPanel
            state={state} setState={setState}
          hasProgress={hasProgress}
          isSuggestingTopic={isSuggestingTopic} isSuggestingUserRole={isSuggestingUserRole} isSuggestingOne={isSuggestingOne} isSuggestingFour={isSuggestingFour}
          isInferring={isInferring} isGeneratingAvatar={isGeneratingAvatar}
          suggestTopic={suggestTopic} suggestUserRole={suggestUserRole} startDebate={startDebate}
          startNewDebate={startNewDebate} cloneDebate={cloneDebate}
          openSettings={openSettings} saveToHistory={saveToHistory}
          addParticipant={addParticipant} addAiSuggestedParticipant={addAiSuggestedParticipant}
          generateFourParticipants={generateFourParticipants}
          updateParticipant={updateParticipant} removeParticipant={removeParticipant}
          inferParticipantDetails={inferParticipantDetails} saveParticipant={saveParticipant}
          generateAvatar={generateAvatar} handleAvatarUpload={handleAvatarUpload}
          setShowHistory={setShowHistory} setShowSavedParticipants={setShowSavedParticipants}
          setIsSettingUp={setIsSettingUp}
        />
        </>
      ) : (
        <div className="debate-view flex flex-col h-[100dvh]">
          <div className="studio-frame flex-1 min-h-0 w-full overflow-hidden relative">
            <DebateHeader
              generatingSpeakerId={shownThinker} openingSpeakerId={generatingSpeakerId}
              state={state}
              goBack={leaveDebate}
              openSettings={openSettings}
              openHistory={() => setShowHistory(true)}
              onAvatarClick={(p) => setSelectedProfile(p)}
              isUserResponding={isUserResponding}
              onAirCount={onAir.shown}
            />
            {errorBanner}
            <MessageList
              state={state} isUserResponding={isUserResponding}
              isSummarizing={isSummarizing}
              continueDebate={continueDebate} generateSummary={generateSummary}
              startNewDebate={startNewDebate}
              onAvatarClick={(p) => setSelectedProfile(p)}
              generatingSpeakerId={shownThinker} showThinkingRow={showThinkingRow}
              logCount={logCount} onAirIndex={onAir.shown - 1}
            />
            <footer className="studio-controls">
              <div className="studio-controls-row">
                <button className="studio-primary btn btn-primary btn-lg" disabled={state.isFinished || state.isDebating || isUserResponding || (debateLoopRef.current && (!state.isManualProgression || !state.pendingMessage))}
                  onClick={() => {
                    // Pressed = read: the monitor cuts at once, to the remark this press brings up.
                    onAir.flush(state.messages.length + (state.pendingMessage ? 1 : 0));
                    if (state.pendingMessage) revealNextMessage(); else resumeDebate();
                  }}>次の発言</button>
                <button className="studio-auto btn btn-outline" aria-pressed={!state.isManualProgression && debateLoopRef.current}
                  disabled={state.isFinished || isUserResponding}
                  onClick={() => {
                    const wasAuto = !state.isManualProgression && debateLoopRef.current;
                    if (wasAuto) stopDebate();
                    setState(prev => ({ ...prev, isManualProgression: wasAuto }));
                    if (!wasAuto) resumeDebate();
                  }}><span className="tally" aria-hidden="true" />{!state.isManualProgression && debateLoopRef.current ? '自動進行を止める' : '自動で続ける'}</button>
                <button className="btn btn-outline" disabled={isSummarizing || isUserResponding || !hasProgress || (state.isFinished && !!state.summary)}
                  onClick={state.isFinished ? generateSummary : generateMidSummary}>まとめる</button>
                <span className="studio-remaining">残り <strong key={remaining}>{remaining}</strong> 発言</span>
              </div>
              <UserInputBar
              userMessage={userMessage} setUserMessage={setUserMessage}
              isUserResponding={isUserResponding} isInputFocused={isInputFocused}
              setIsInputFocused={setIsInputFocused}
              stopDebate={stopDebate}
              handleUserSpeak={() => { onAir.flush(state.messages.length); handleUserSpeak(); }}
              isDebating={state.isDebating}
              generateInterventionIdea={generateInterventionIdea}
              isGeneratingIdea={isGeneratingIdea}
              isFinished={state.isFinished}
              summary={state.summary}
              />
            </footer>
          </div>
        </div>
      )}
      <HistoryModal
        showHistory={showHistory} setShowHistory={setShowHistory}
        history={state.history} loadSession={loadSession}
        deleteSession={deleteSession} copySettingsFromSession={copySettingsFromSession}
      />
      <SettingsModal
        showSettings={showSettings} setShowSettings={setShowSettings} section={settingsSection}
        apiKeysList={apiKeysList} setApiKeysList={setApiKeysList}
        activeKeyId={activeKeyId} setActiveKeyId={setActiveKeyId}
        newKeyName={newKeyName} setNewKeyName={setNewKeyName}
        newKeyValue={newKeyValue} setNewKeyValue={setNewKeyValue}
        setHasApiKey={setHasApiKey}
        onConnectionRemoved={(id) => setState(prev => prev.participants.some(p => p.connectionId === id)
          ? { ...prev, participants: prev.participants.map(p => p.connectionId === id ? { ...p, connectionId: undefined } : p) }
          : prev)}
      />
      <SavedParticipantsModal
        showSavedParticipants={showSavedParticipants}
        setShowSavedParticipants={setShowSavedParticipants}
        savedParticipants={savedParticipants}
        addSavedParticipant={addSavedParticipant}
        deleteSavedParticipant={deleteSavedParticipant}
      />
      <Tutorial
        isSetupVisible={isSettingUp}
        ready={isStateLoaded}
        showSetup={showSetupForTour}
      />
      <ConsentDialog />
      <ProfileModal
        participant={selectedProfile}
        speaker={selectedProfile ? speakerSlots(state.participants).get(selectedProfile.id) : undefined}
        onClose={() => setSelectedProfile(null)}
      />
    </div>
  );
}
