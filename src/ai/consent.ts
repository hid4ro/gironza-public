import { useSyncExternalStore } from 'react';
import { localState } from '../storage';
import { AIUnavailableError, DECLINED_MESSAGE } from './errors';

// Before the first request through the app's Workers AI route, the person is
// told where the text goes and chooses. The answer is kept on the device and
// can be changed in settings.
const CONSENT_KEY = 'ai_server_consent';
const WORKERS_APPROVAL = 'workers-v1-granted';
export type ConsentAnswer = 'granted' | 'declined';

let waiting: Array<{ resolve: (granted: boolean) => void; reject: (error: Error) => void }> = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());

export function getConsent(): ConsentAnswer | null {
  const value = localState.getItem(CONSENT_KEY);
  // Earlier approvals covered a different AI provider.
  if (value === WORKERS_APPROVAL) return 'granted';
  return value === 'declined' ? value : null;
}

export function setConsent(answer: ConsentAnswer | null) {
  if (answer) localState.setItem(CONSENT_KEY, answer === 'granted' ? WORKERS_APPROVAL : answer);
  else localState.removeItem(CONSENT_KEY);
  emit();
}

/** Resolves true when sending is allowed, false when dismissed, and rejects on explicit refusal. */
export function requestServerConsent(): Promise<boolean> {
  const answer = getConsent();
  if (answer === 'granted') return Promise.resolve(true);
  if (answer === 'declined') return Promise.reject(new AIUnavailableError('declined', DECLINED_MESSAGE));
  return new Promise((resolve, reject) => {
    waiting.push({ resolve, reject });
    emit();
  });
}

export function answerConsent(granted: boolean) {
  const resolvers = waiting;
  waiting = [];
  setConsent(granted ? 'granted' : 'declined');
  resolvers.forEach(({ resolve, reject }) => {
    if (granted) resolve(true);
    else reject(new AIUnavailableError('declined', DECLINED_MESSAGE));
  });
}

/** Closes the question without remembering an answer (Esc). */
export function cancelConsent() {
  const resolvers = waiting;
  waiting = [];
  emit();
  resolvers.forEach(({ resolve }) => resolve(false));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useConsentPending = () => useSyncExternalStore(subscribe, () => waiting.length > 0);
export const useConsentAnswer = () => useSyncExternalStore(subscribe, getConsent);
