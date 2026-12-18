import { useState, useEffect } from 'react';
import { GoogleGenAI } from '@google/genai';
import { IS_DEMO } from '../mode';
import { localState } from '../storage';
import { DemoAI } from '../demo/demoAI';
import { serverAI } from '../ai/serverClient';
import { requestServerConsent } from '../ai/consent';
import { AIUnavailableError, OFFLINE_MESSAGE } from '../ai/errors';

export type ApiKeyEntry = { id: string; name: string; key: string; isEnv?: boolean };
export type AIClient = { models: { generateContent: (params: any) => Promise<any> } };
export type SettingsSection = 'api-keys' | 'ai-usage' | 'connections';

const demoAI = new DemoAI();

// Registered keys are stored in this browser. The app's Workers AI credentials
// stay on the server (api/generate.js).
export const getAvailableApiKeys = (): ApiKeyEntry[] => {
  const keys: ApiKeyEntry[] = [];
  try {
    const local = localState.getItem('gemini_api_keys_list');
    if (local) {
      const parsed = JSON.parse(local);
      if (Array.isArray(parsed)) keys.push(...parsed);
    }
  } catch (e) {}

  const legacyKey = localState.getItem('gemini_api_key');
  if (legacyKey && !keys.find(k => k.key === legacyKey)) {
    keys.push({ id: 'legacy_local', name: 'Saved Key', key: legacyKey, isEnv: false });
  }
  return keys;
};

export const getApiKey = () => {
  const activeId = localState.getItem('active_gemini_api_key_id');
  const keys = getAvailableApiKeys();
  if (activeId) {
    const found = keys.find(k => k.id === activeId);
    if (found) return found.key;
  }
  if (keys.length > 0) return keys[0].key;
  return '';
};

/**
 * The client every AI feature uses: the demo responder in the demo, the
 * person's own key when they registered one (the original direct calls), and
 * otherwise the app's server route after the person agreed to it.
 * Resolves null when the person dismissed the consent dialog.
 */
export const getAI = async (): Promise<AIClient | null> => {
  if (IS_DEMO) return demoAI;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new AIUnavailableError('offline', OFFLINE_MESSAGE);
  }
  const apiKey = getApiKey();
  if (apiKey) return new GoogleGenAI({ apiKey });
  return (await requestServerConsent()) ? serverAI : null;
};

export const useApiKey = () => {
  const [hasApiKey, setHasApiKey] = useState<boolean>(() => !!getApiKey());
  const [settingsSection, setSettingsSection] = useState<SettingsSection>();
  const [showSettings, setShowSettings] = useState(false);
  const [apiKeysList, setApiKeysList] = useState<ApiKeyEntry[]>([]);
  const [activeKeyId, setActiveKeyId] = useState<string>('');
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyValue, setNewKeyValue] = useState('');

  useEffect(() => {
    if (IS_DEMO || getApiKey() || !window.aistudio?.hasSelectedApiKey) return;
    window.aistudio.hasSelectedApiKey().then(setHasApiKey).catch(() => {});
  }, []);

  const openSettings = (section?: SettingsSection) => {
    setSettingsSection(section);
    const keys = getAvailableApiKeys();
    setApiKeysList(keys);
    setActiveKeyId(localState.getItem('active_gemini_api_key_id') || keys[0]?.id || '');
    setShowSettings(true);
  };

  return {
    hasApiKey, setHasApiKey,
    showSettings, setShowSettings, settingsSection,
    apiKeysList, setApiKeysList,
    activeKeyId, setActiveKeyId,
    newKeyName, setNewKeyName,
    newKeyValue, setNewKeyValue,
    getApiKey,
    getAI,
    openSettings,
  };
};
