import { useState, useEffect, useRef } from 'react';
import { getStored, setStored, localState } from '../storage';
import { DebateState, Participant } from '../types';
import { DEFAULT_PARTICIPANTS, DEFAULT_TOPICS, DEFAULT_MODEL } from '../constants';
import { IS_DEMO } from '../mode';
import { READING_SPEED, readingSpeedOrDefault } from '../onAirQueue';

// Demo only: saved sample debates from the older cast (names ending in 役) get today's cast.
function refreshSampleCastOnce<T extends Pick<DebateState, 'participants' | 'messages'> & Partial<Pick<DebateState, 'pendingMessage'>>>(session: T): T {
  const participants = Array.isArray(session.participants) ? session.participants : DEFAULT_PARTICIPANTS;
  const replaced = new Map<string, Participant>();
  for (const person of participants) {
    const replacement = DEFAULT_PARTICIPANTS.find(sample => sample.id === person.id);
    if (replacement && person.name.endsWith('役')) replaced.set(person.id, replacement);
  }
  const refreshMessage = (message: DebateState['messages'][number]) => {
    const speaker = replaced.get(message.participantId);
    return speaker ? { ...message, participantName: speaker.name } : message;
  };
  return {
    ...session,
    participants: participants.map(person => replaced.get(person.id) ?? person),
    messages: Array.isArray(session.messages) ? session.messages.map(refreshMessage) : [],
    pendingMessage: session.pendingMessage ? refreshMessage(session.pendingMessage) : null,
  };
}

const refreshSampleCast = <T extends Pick<DebateState, 'participants' | 'messages'> & Partial<Pick<DebateState, 'pendingMessage'>>>(session: T): T =>
  IS_DEMO ? refreshSampleCastOnce(session) : session;


export const useDebateState = () => {
  const [state, setState] = useState<DebateState>({
    sessionId: `s-${Date.now()}`,
    topic: DEFAULT_TOPICS[IS_DEMO ? 0 : Math.floor(Math.random() * DEFAULT_TOPICS.length)],
    participants: DEFAULT_PARTICIPANTS,
    messages: [],
    isDebating: false,
    isManualProgression: IS_DEMO,
    pendingMessage: null,
    currentTurnIndex: 0,
    maxTurns: IS_DEMO ? 9 : 20,
    turnDelay: IS_DEMO ? 2000 : 10000,
    readingSpeed: READING_SPEED.fallback,
    isWaitingForUserAction: false,
    history: [],
    model: DEFAULT_MODEL,
    isFinished: false,
    userRole: '観客',
  });
  const [isStateLoaded, setIsStateLoaded] = useState(false);
  const [savedParticipants, setSavedParticipants] = useState<Participant[]>([]);
  const [showSavedParticipants, setShowSavedParticipants] = useState(false);
  const stateRef = useRef<DebateState>(state);

  useEffect(() => {
    const loadState = async () => {
      try {
        const savedParts = await getStored('saved_participants');
        if (savedParts) {
          setSavedParticipants(Array.isArray(savedParts) ? savedParts : []);
        } else {
          const localSavedParts = localState.getItem('saved_participants');
          if (localSavedParts) {
            setSavedParticipants(JSON.parse(localSavedParts));
          }
        }

        const saved = await getStored('debate_state');
        if (saved) {
          const parsed = refreshSampleCast(typeof saved === 'string' ? JSON.parse(saved) as DebateState : saved as DebateState);
          setState({
            sessionId: parsed.sessionId || `s-${Date.now()}`,
            ...parsed,
            participants: Array.isArray(parsed.participants) ? parsed.participants : DEFAULT_PARTICIPANTS,
            messages: Array.isArray(parsed.messages) ? parsed.messages : [],
            history: Array.isArray(parsed.history) ? parsed.history.map(refreshSampleCast) : [],
            isDebating: false,
            isWaitingForUserAction: false,
            isFinished: parsed.isFinished || false,
            isManualProgression: parsed.isManualProgression || false,
            pendingMessage: parsed.pendingMessage || null,
            userRole: parsed.userRole || '観客',
            readingSpeed: readingSpeedOrDefault(parsed.readingSpeed),
          });
        } else {
          // Fallback to localStorage for migration
          const localSaved = localState.getItem('debate_state');
          if (localSaved) {
            const parsed = refreshSampleCast(JSON.parse(localSaved) as DebateState);
            setState({
              sessionId: parsed.sessionId || `s-${Date.now()}`,
              ...parsed,
              participants: Array.isArray(parsed.participants) ? parsed.participants : DEFAULT_PARTICIPANTS,
              messages: Array.isArray(parsed.messages) ? parsed.messages : [],
              history: Array.isArray(parsed.history) ? parsed.history.map(refreshSampleCast) : [],
              isDebating: false,
              isWaitingForUserAction: false,
              isFinished: parsed.isFinished || false,
              isManualProgression: parsed.isManualProgression || false,
              pendingMessage: parsed.pendingMessage || null,
              userRole: parsed.userRole || '観客',
              readingSpeed: readingSpeedOrDefault(parsed.readingSpeed),
            });
          }
        }
      } catch (e) {
        console.error("Failed to load state from IndexedDB", e);
      } finally {
        setIsStateLoaded(true);
      }
    };
    loadState();
  }, []);

  // Keep stateRef in sync and save to IndexedDB
  useEffect(() => {
    stateRef.current = state;
    if (!isStateLoaded) return;
    const { isDebating, error, ...toSave } = state;
    setStored('debate_state', toSave).catch(e => {
      console.error("Failed to save state to IndexedDB.", e);
    });
  }, [state, isStateLoaded]);

  return {
    state, setState,
    isStateLoaded,
    savedParticipants, setSavedParticipants,
    showSavedParticipants, setShowSavedParticipants,
    stateRef,
  };
};
