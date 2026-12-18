import React, { useEffect, useRef, useState } from 'react';
import { Settings, X, Plus, Trash2, Download, Upload, AlertTriangle, HelpCircle, CheckCircle2, AlertCircle, RefreshCw, Key, ExternalLink } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { GoogleGenAI } from '@google/genai';
import { localState, getStored, setStored, resetSavedData } from '../storage';
import { IS_DEMO } from '../mode';
import { DemoNotice } from '../demo/DemoNotice';
import { describeKeyTestError } from '../ai/errors';
import { setConsent, useConsentAnswer } from '../ai/consent';
import type { SettingsSection } from '../hooks/useApiKey';
import { ConnectionsSection } from './ConnectionsSection';
import { AccountSection } from './AccountSection';

interface SettingsModalProps {
  showSettings: boolean;
  section?: SettingsSection;
  setShowSettings: (v: boolean) => void;
  apiKeysList: { id: string; name: string; key: string; isEnv?: boolean }[];
  setApiKeysList: (v: { id: string; name: string; key: string; isEnv?: boolean }[]) => void;
  activeKeyId: string;
  setActiveKeyId: (v: string) => void;
  newKeyName: string;
  setNewKeyName: (v: string) => void;
  newKeyValue: string;
  setNewKeyValue: (v: string) => void;
  setHasApiKey: (v: boolean) => void;
  /** A speaker's own AI was deleted: speakers using it go back to the default. */
  onConnectionRemoved: (id: string) => void;
}

export const SettingsModal = ({
  showSettings, setShowSettings, section,
  apiKeysList, setApiKeysList,
  activeKeyId, setActiveKeyId,
  newKeyName, setNewKeyName,
  newKeyValue, setNewKeyValue,
  setHasApiKey, onConnectionRemoved
}: SettingsModalProps) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showConfirmReset, setShowConfirmReset] = useState(false);
  const [importStatus, setImportStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [keyInputError, setKeyInputError] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showSettings || !section) return;
    const target = panelRef.current?.querySelector<HTMLElement>(`#${section}`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
  }, [showSettings, section]);

  const [testStatus, setTestStatus] = useState<{ loading: boolean; success?: boolean; message?: string }>({ loading: false });
  const [showDemoNotice, setShowDemoNotice] = useState(false);
  const consent = useConsentAnswer();

  const isAIStudio = typeof window !== 'undefined' && !!(window as any).aistudio?.openSelectKey;

  const handleTestKey = async (apiKey: string) => {
    if (IS_DEMO) {
      setShowDemoNotice(true);
      return;
    }
    if (!apiKey) {
      setTestStatus({ loading: false, success: false, message: 'キーが空です。' });
      return;
    }
    setTestStatus({ loading: true });
    try {
      const ai = new GoogleGenAI({ apiKey });
      const res = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: 'Ping',
      });
      if (res.text) {
        setTestStatus({ loading: false, success: true, message: '接続テスト成功！Gemini APIは正常に動作しています。' });
      } else {
        setTestStatus({ loading: false, success: false, message: '接続テストに失敗しました。' });
      }
    } catch (error) {
      setTestStatus({ loading: false, success: false, message: describeKeyTestError(error) });
    }
  };

  const handleExport = async () => {
    const debateState = await getStored('debate_state');
    const savedParticipants = await getStored('saved_participants');
    
    const data = {
      debate_state: debateState,
      saved_participants: savedParticipants,
      customGenres: localState.getItem('custom_genres'),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gironza-backup-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const data = JSON.parse(event.target?.result as string);
        
        if (data.debate_state) await setStored('debate_state', data.debate_state);
        if (data.saved_participants) await setStored('saved_participants', data.saved_participants);
        
        // Legacy support
        if (data.history) {
          const legacyState = { history: JSON.parse(data.history) };
          await setStored('debate_state', legacyState);
        }
        if (data.savedParticipants) {
          await setStored('saved_participants', JSON.parse(data.savedParticipants));
        }

        if (data.customGenres) localState.setItem('custom_genres', data.customGenres);
        
        setImportStatus('success');
        setTimeout(() => window.location.reload(), 1000);
      } catch (err) {
        setImportStatus('error');
        setTimeout(() => setImportStatus('idle'), 3000);
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleConfirmReset = () => {
    void resetSavedData().catch(() => window.alert('保存データを消去できませんでした。'));
  };

  const removeKey = (id: string) => {
    const newList = apiKeysList.filter(k => k.id !== id);
    setApiKeysList(newList);

    const localKeys = newList.filter(k => !k.isEnv);
    localState.setItem('gemini_api_keys_list', JSON.stringify(localKeys));

    if (activeKeyId === id) {
        const newActiveId = newList[0]?.id || '';
        setActiveKeyId(newActiveId);
        if (newActiveId) {
          localState.setItem('active_gemini_api_key_id', newActiveId);
        } else {
          localState.removeItem('active_gemini_api_key_id');
        }
        setHasApiKey(newList.length > 0);
    }
  };

  const addKey = () => {
    if (!newKeyValue.trim()) { setKeyInputError(true); return; }
    if (IS_DEMO) { setShowDemoNotice(true); return; }
    const newKey = { id: `k-${Date.now()}`, name: newKeyName.trim() || 'Gemini APIキー', key: newKeyValue.trim(), isEnv: false };
    const newList = [...apiKeysList, newKey];
    setApiKeysList(newList);
    setActiveKeyId(newKey.id);
    setHasApiKey(true);
    setNewKeyName('');
    setNewKeyValue('');

    const localKeys = newList.filter(k => !k.isEnv);
    localState.setItem('gemini_api_keys_list', JSON.stringify(localKeys));
    localState.setItem('active_gemini_api_key_id', newKey.id);
  };

  return (
    <AnimatePresence>
      {showSettings && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="modal-overlay z-[100] overflow-y-auto"
          onClick={() => setShowSettings(false)}
        >
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label="設定"
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="modal settings-modal max-w-2xl my-auto max-h-[90dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <h2><Settings size={20} /> 設定</h2>
              <button onClick={() => setShowSettings(false)} aria-label="閉じる" className="icon-btn"><X size={20} /></button>
            </div>

            {/* One sheet, one row per subject: the heading on the left, its controls on the right (stacked on a phone). */}
            <div className="settings-sheet">
              {IS_DEMO && (
                <div className="settings-account">
                  <p className="text-base"><span className="text-muted">アカウント：</span><strong>デモ用アカウント</strong></p>
                  <p className="text-sm text-muted">サンプルの議題で動くデモです。固定の応答で答えます。</p>
                </div>
              )}

              {!IS_DEMO && <AccountSection />}

              {!IS_DEMO && (
                <section className="settings-row" id="ai-usage" tabIndex={-1}>
                  <div className="settings-label">
                    <h3 className="modal-section-title">AIの使い方</h3>
                  </div>
                  <div className="settings-body">
                    <p className="settings-text">
                      キーが無いときは、このアプリのサーバーを通して議論の内容を Cloudflare Workers AI に送ります。
                      Cloudflare Workers AI の通常の処理では、入力と出力はリクエストの完了後に保存されず、学習にも使われません。
                      アバター画像を探すときは、参加者の名前を Wikipedia に送ります。
                    </p>
                    <label className="toggle settings-consent cursor-pointer">
                      <input
                        type="checkbox"
                        checked={consent === 'granted'}
                        onChange={(e) => setConsent(e.target.checked ? 'granted' : 'declined')}
                        className="sr-only"
                      />
                      <span className="switch" aria-hidden="true" />
                      <span>キーが無いときの Cloudflare Workers AI と、アバター検索の Wikipedia への送信を許可する</span>
                    </label>
                    {consent === null && <p className="field-help">まだ選んでいません。最初にAIを使うときに確かめます。</p>}
                  </div>
                </section>
              )}

              {/* API Key Section */}
              <section className="settings-row" id="api-keys" tabIndex={-1}>
                <div className="settings-label">
                  <h3 className="modal-section-title">APIキー管理</h3>
                  {isAIStudio && (
                    <button
                      onClick={() => (window as any).aistudio?.openSelectKey?.()}
                      className="btn btn-outline btn-sm"
                    >
                      <Key size={13} />
                      AI Studioで選択
                    </button>
                  )}
                </div>
                <div className="settings-body">
                  {apiKeysList.length > 0 && (
                    <ul className="key-list">
                      {apiKeysList.map(key => {
                        const active = activeKeyId === key.id;
                        return (
                          <li key={key.id} className="key-row" data-active={active || undefined}>
                            <button onClick={() => {
                              if (IS_DEMO) { setShowDemoNotice(true); return; }
                              setActiveKeyId(key.id);
                              localState.setItem('active_gemini_api_key_id', key.id);
                              setTestStatus({ loading: false });
                            }} className="key-pick">
                              <span className="key-mark" aria-hidden="true" />
                              <span className="key-name">{key.name}</span>
                              {active && <span className="key-in-use">（使用中）</span>}
                            </button>
                            {!key.isEnv && (
                              <button onClick={() => removeKey(key.id)} aria-label="APIキーを削除" className="icon-btn icon-btn-danger"><Trash2 size={18} /></button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {/* Test Connection Button & Status */}
                  {(IS_DEMO || apiKeysList.length > 0) && (
                    <div>
                      <button
                        onClick={() => {
                          const activeKey = apiKeysList.find(k => k.id === activeKeyId)?.key || '';
                          handleTestKey(activeKey);
                        }}
                        disabled={testStatus.loading}
                        className="btn btn-outline w-full"
                      >
                        <RefreshCw size={16} className={testStatus.loading ? "animate-spin" : ""} />
                        選択中のキーでAPI接続テストを実行
                      </button>

                      {testStatus.message && (
                        <div className={`mt-2 p-3 text-sm rounded-[10px] flex items-start gap-2 ${testStatus.success ? 'bg-paper-3 text-success border border-success' : 'bg-error-soft text-error border border-error'}`}>
                          {testStatus.success ? <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-success" /> : <AlertCircle size={16} className="shrink-0 mt-0.5 text-error" />}
                          <div role="status" className="min-w-0 break-words leading-relaxed">{testStatus.message}</div>
                        </div>
                      )}
                    </div>
                  )}

                  {showDemoNotice && <DemoNotice />}

                  <div className="key-add">
                    <input type="text" placeholder="キーの名前 (例: Personal Key)" value={newKeyName} onChange={(e) => setNewKeyName(e.target.value)} className="field" />
                    <input type="password" placeholder="Gemini APIキー (AIzaSy...)" value={newKeyValue} onChange={(e) => { setNewKeyValue(e.target.value); setKeyInputError(false); }} className="field" />
                    <button onClick={addKey} className="btn btn-solid w-full"><Plus size={16} /> 新しいAPIキーを追加</button>
                    {!IS_DEMO && <p className="field-help">自分のキーを登録すると、議論の内容はそのキーで Google の Gemini に直接送られます。</p>}
                    {keyInputError && <p role="alert" className="text-sm text-error">キーを入力してください。</p>}
                    <p className="field-help">
                      ※ 「permission denied」等のエラー時は、
                      <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" className="underline font-bold text-ink-2 hover:text-ink inline-flex items-center gap-0.5 mx-1 min-h-0">
                        Google AI Studio <ExternalLink size={12} />
                      </a>
                      で無料キーを作成して追加してください。
                    </p>
                  </div>
                </div>
              </section>

              {!IS_DEMO && <ConnectionsSection onRemoved={onConnectionRemoved} />}

              {/* Data Management Section */}
              <section className="settings-row">
                <div className="settings-label">
                  <h3 className="modal-section-title">データ管理</h3>
                </div>
                <div className="settings-body">
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      onClick={handleExport}
                      className="btn btn-outline settings-tile"
                    >
                      <Download size={20} />
                      <span>エクスポート</span>
                    </button>

                    <label className="btn btn-outline settings-tile cursor-pointer">
                      <Upload size={20} />
                      <span>インポート</span>
                      <input
                        type="file"
                        accept=".json"
                        className="sr-only"
                        ref={fileInputRef}
                        onChange={handleImport}
                      />
                    </label>
                  </div>
                  {importStatus === 'error' && <p className="text-sm text-error font-bold">ファイルの読み込みに失敗しました。</p>}
                  {importStatus === 'success' && <p className="text-sm text-success font-bold">インポート成功！再読み込みします...</p>}

                  <div className="settings-danger">
                    {showConfirmReset ? (
                      <div className="settings-confirm">
                        <p className="text-sm font-bold text-error leading-relaxed">
                          本当にすべてのデータを削除しますか？<br/>この操作は取り消せません。
                        </p>
                        <div className="flex gap-2">
                          <button
                            onClick={() => setShowConfirmReset(false)}
                            className="btn btn-outline flex-1"
                          >
                            キャンセル
                          </button>
                          <button
                            onClick={handleConfirmReset}
                            className="btn btn-danger flex-1"
                          >
                            削除する
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        onClick={() => setShowConfirmReset(true)}
                        className="btn btn-danger-outline w-full"
                      >
                        <AlertTriangle size={18} />
                        <span>すべてのデータをリセット</span>
                      </button>
                    )}

                    <p className="field-help">
                      ※この端末の履歴、保存した参加者、APIキー設定などがすべて削除され、ログインも解除されます。同期したクラウドのデータは残ります。
                    </p>
                  </div>
                </div>
              </section>
            </div>

            <div className="settings-foot">
              <button
                onClick={() => {
                  setShowSettings(false);
                  setTimeout(() => {
                    window.dispatchEvent(new CustomEvent('start-tutorial'));
                  }, 300);
                }}
                className="btn btn-outline"
              >
                <HelpCircle size={18} />
                <span>使い方（チュートリアル）を見る</span>
              </button>
              <span className="text-xs text-muted tabular-nums">
                ビルド日時：{__BUILD_TIME__}
              </span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
