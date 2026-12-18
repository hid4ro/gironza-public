import { useState } from 'react';
import { Pencil, Trash2, Plus, RefreshCw, CheckCircle2, AlertCircle } from 'lucide-react';
import {
  type AIConnection, type AIProvider,
  OPENAI_PRESETS, PROVIDER_LABELS,
  baseUrlProblem, connectionHost, isLocalUrl, maskKey, newConnectionId,
  removeConnection, saveConnection, testConnection, trimBaseUrl, useConnections,
} from '../ai/connections';
import { DEFAULT_MODEL } from '../constants';

const MODEL_PLACEHOLDERS: Record<AIProvider, string> = {
  gemini: DEFAULT_MODEL,
  anthropic: 'claude-sonnet-5-5',
  openai: 'サービスのモデル名',
};

type Draft = { provider: AIProvider; baseUrl: string; model: string; name: string; key: string };
const emptyDraft: Draft = { provider: 'gemini', baseUrl: OPENAI_PRESETS[0].url, model: '', name: '', key: '' };

interface ConnectionsSectionProps {
  /** A connection was deleted: speakers using it go back to the default AI. */
  onRemoved: (id: string) => void;
}

/** 設定の「話者ごとのAI」: the person's own AIs, each usable by any speaker. */
export function ConnectionsSection({ onRemoved }: ConnectionsSectionProps) {
  const connections = useConnections();
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [editing, setEditing] = useState<AIConnection | null>(null);
  const [problem, setProblem] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [test, setTest] = useState<{ loading: boolean; ok?: boolean; message?: string }>({ loading: false });

  const isOpenAI = draft.provider === 'openai';
  const local = isOpenAI && isLocalUrl(draft.baseUrl);
  const ollama = local && /:11434(\/|$)/.test(draft.baseUrl.trim());
  // When editing, an empty key field keeps the saved key (it is never put back on screen).
  const keepsKey = !!editing && !draft.key.trim() && editing.provider === draft.provider;

  const change = (updates: Partial<Draft>) => {
    setDraft(prev => ({ ...prev, ...updates }));
    setProblem('');
    setTest({ loading: false });
  };

  /** The form as a connection, or a reason it cannot be one yet. */
  const build = (): AIConnection | string => {
    const model = draft.model.trim();
    if (!model) return 'モデル名を入れてください。';
    if (isOpenAI) {
      const urlProblem = baseUrlProblem(draft.baseUrl);
      if (urlProblem) return urlProblem;
    }
    const key = draft.key.trim() || (keepsKey ? editing!.key : '');
    if (!key && !local) return 'キーを入れてください。';
    return {
      id: editing?.id ?? newConnectionId(),
      name: draft.name.trim() || model,
      provider: draft.provider,
      ...(isOpenAI ? { baseUrl: trimBaseUrl(draft.baseUrl) } : {}),
      model,
      key,
    };
  };

  const reset = () => {
    setDraft(emptyDraft);
    setEditing(null);
    setProblem('');
    setTest({ loading: false });
  };

  const save = () => {
    const conn = build();
    if (typeof conn === 'string') { setProblem(conn); return; }
    saveConnection(conn);
    reset();
  };

  const check = async () => {
    const conn = build();
    if (typeof conn === 'string') { setProblem(conn); return; }
    setTest({ loading: true });
    const result = await testConnection(conn);
    setTest({ loading: false, ok: result.ok, message: result.message });
  };

  const startEdit = (conn: AIConnection) => {
    setEditing(conn);
    setConfirmId(null);
    setDraft({
      provider: conn.provider,
      baseUrl: conn.baseUrl ?? OPENAI_PRESETS[0].url,
      model: conn.model,
      name: conn.name === conn.model ? '' : conn.name,
      key: '',
    });
    setProblem('');
    setTest({ loading: false });
  };

  const remove = (id: string) => {
    removeConnection(id);
    setConfirmId(null);
    if (editing?.id === id) reset();
    onRemoved(id);
  };

  return (
    <section className="settings-row" id="connections" tabIndex={-1}>
      <div className="settings-label">
        <h3 className="modal-section-title">話者ごとのAI</h3>
      </div>
      <div className="settings-body">
        <p className="settings-text">自分のキーで使うAIを登録すると、参加者カードの「AI」で話者ごとに選べます。</p>

        {connections.length > 0 && (
          <ul className="key-list">
            {connections.map(conn => (
              <li key={conn.id} className="conn-row" data-editing={editing?.id === conn.id || undefined}>
                {confirmId === conn.id ? (
                  <div className="conn-confirm">
                    <p className="text-sm font-bold text-error leading-relaxed">「{conn.name}」を削除しますか？この接続を選んだ話者は既定のAIに戻ります。</p>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setConfirmId(null)} className="btn btn-outline btn-sm flex-1">やめる</button>
                      <button type="button" onClick={() => remove(conn.id)} className="btn btn-danger btn-sm flex-1">削除する</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="conn-info">
                      <span className="key-name">{conn.name}</span>
                      <span className="conn-meta">
                        <span className="conn-kind">{PROVIDER_LABELS[conn.provider]}</span>
                        <span>{conn.model}</span>
                        <span>{connectionHost(conn)}</span>
                        <span className="tabular-nums">{maskKey(conn.key)}</span>
                      </span>
                    </div>
                    <button type="button" onClick={() => startEdit(conn)} aria-label={`${conn.name} を編集`} className="icon-btn"><Pencil size={18} /></button>
                    <button type="button" onClick={() => setConfirmId(conn.id)} aria-label={`${conn.name} を削除`} className="icon-btn icon-btn-danger"><Trash2 size={18} /></button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}

        <div className="key-add conn-form">
          {editing && <p className="text-sm font-bold text-ink">「{editing.name}」を編集中</p>}

          <div>
            <span className="field-label" id="conn-kind-label">種類</span>
            <div className="segmented" role="group" aria-labelledby="conn-kind-label">
              {(Object.keys(PROVIDER_LABELS) as AIProvider[]).map(provider => (
                <button key={provider} type="button" aria-pressed={draft.provider === provider}
                  onClick={() => change({ provider })}>
                  {PROVIDER_LABELS[provider]}
                </button>
              ))}
            </div>
          </div>

          {isOpenAI && (
            <div>
              <label className="field-label" htmlFor="conn-url">URL</label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {OPENAI_PRESETS.map(preset => (
                  <button key={preset.url} type="button" className="chip"
                    aria-pressed={trimBaseUrl(draft.baseUrl) === preset.url}
                    onClick={() => change({ baseUrl: preset.url })}>
                    {preset.label}
                  </button>
                ))}
              </div>
              <input id="conn-url" type="url" inputMode="url" autoComplete="off" spellCheck={false}
                value={draft.baseUrl} onChange={(e) => change({ baseUrl: e.target.value })}
                placeholder="https://example.com/v1" className="field" />
            </div>
          )}

          <div>
            <label className="field-label" htmlFor="conn-model">モデル名</label>
            <input id="conn-model" type="text" autoComplete="off" spellCheck={false}
              value={draft.model} onChange={(e) => change({ model: e.target.value })}
              placeholder={MODEL_PLACEHOLDERS[draft.provider]} className="field" />
          </div>

          <div>
            <label className="field-label" htmlFor="conn-name">表示名</label>
            <input id="conn-name" type="text" autoComplete="off" maxLength={40}
              value={draft.name} onChange={(e) => change({ name: e.target.value })}
              placeholder={draft.model.trim() || 'モデル名と同じ'} className="field" />
            <p className="field-help mt-1">モニターの名前の横に出ます。</p>
          </div>

          <div>
            <label className="field-label" htmlFor="conn-key">キー{local && <span className="font-normal text-muted">（このパソコンで動かすAIなら要りません）</span>}</label>
            <input id="conn-key" type="password" autoComplete="off" spellCheck={false}
              value={draft.key} onChange={(e) => change({ key: e.target.value })}
              placeholder={keepsKey ? `${maskKey(editing!.key)}（変えないときは空のまま）` : ''}
              className="field" />
          </div>

          {problem && <p role="alert" className="text-sm text-error">{problem}</p>}

          <button type="button" onClick={check} disabled={test.loading} className="btn btn-outline w-full">
            <RefreshCw size={16} className={test.loading ? 'animate-spin' : ''} />
            接続を確かめる
          </button>
          {test.message && (
            <div className={`p-3 text-sm rounded-[10px] flex items-start gap-2 ${test.ok ? 'bg-paper-3 text-success border border-success' : 'bg-error-soft text-error border border-error'}`}>
              {test.ok ? <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-success" /> : <AlertCircle size={16} className="shrink-0 mt-0.5 text-error" />}
              <div role="status" className="min-w-0 break-words leading-relaxed">{test.message}</div>
            </div>
          )}

          <div className="flex gap-2">
            {editing && <button type="button" onClick={reset} className="btn btn-outline flex-1">やめる</button>}
            <button type="button" onClick={save} className="btn btn-solid flex-1">
              {editing ? '保存する' : <><Plus size={16} /> 接続を追加</>}
            </button>
          </div>

          <p className="field-help">キーはこのブラウザの中だけに保存され、AIの会社に直接送られます。Gironza のサーバーは通りません。</p>
          {ollama && (
            <p className="field-help">
              起動するときに OLLAMA_ORIGINS にこのサイトのURLを足してください。
              {typeof window !== 'undefined' && <> （<code className="conn-code">{window.location.origin}</code>）</>}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
