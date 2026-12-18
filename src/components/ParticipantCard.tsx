import { ParticipantAvatar } from './ParticipantAvatar';
import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { UserCircle2, Sparkles, RefreshCw, Eraser, Save, Trash2, Upload, Mic } from 'lucide-react';
import { Participant } from '../types';
import AutoResizeTextarea from './AutoResizeTextarea';
import { preferredSpeaker } from '../speakers';
import { IS_DEMO } from '../mode';
import { useConnections } from '../ai/connections';
import { getApiKey, type SettingsSection } from '../hooks/useApiKey';

const ADD_CONNECTION = '__add';

interface ParticipantCardProps {
  p: Participant;
  isInferring: Record<string, boolean>;
  isGeneratingAvatar: Record<string, boolean>;
  updateParticipant: (id: string, updates: Partial<Participant>) => void;
  removeParticipant: (id: string) => void;
  inferParticipantDetails: (p: Participant) => void;
  saveParticipant: (p: Participant) => void;
  generateAvatar: (p: Participant) => void;
  handleAvatarUpload: (id: string, file: File) => void;
  openSettings?: (section?: SettingsSection) => void;
  disabled?: boolean;
  /** Speaker colour 1..6 (looks only). */
  speaker?: number;
}

export const ParticipantCard: React.FC<ParticipantCardProps> = ({
  p,
  isInferring,
  isGeneratingAvatar,
  updateParticipant,
  removeParticipant,
  inferParticipantDetails,
  saveParticipant,
  generateAvatar,
  handleAvatarUpload,
  openSettings,
  disabled = false,
  speaker,
}) => {
  const [showAvatarMenu, setShowAvatarMenu] = useState(false);
  const connections = useConnections();
  const missingConnection = !!p.connectionId && !connections.some(c => c.id === p.connectionId);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setShowAvatarMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <motion.div 
      layout
      initial={false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.16, ease: [0.7, 0, 0.84, 0] } }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      key={p.id}
      data-speaker={speaker ?? preferredSpeaker(p.color)}
      className="fighter-card"
    >
      {/* トップアクションバー */}
      <div className="flex flex-wrap gap-2 justify-between items-center mb-4">
        {/* 左側：司会者トグル */}
        <label className={`tour-moderator toggle toggle-sm whitespace-nowrap ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
          <input 
            type="checkbox" 
            checked={p.isModerator || false}
            onChange={(e) => updateParticipant(p.id, { isModerator: e.target.checked })}
            disabled={disabled}
            className="sr-only"
          />
          <span className="switch" aria-hidden="true" />
          <span>{p.isModerator ? '司会者' : '司会にする'}</span>
        </label>

        {/* 右側：カード操作ツール群 */}
        <div className="card-tools">
          <button 
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              inferParticipantDetails(p);
            }}
            disabled={disabled || isInferring[p.id]}
            title="入力内容から残りの項目を自動生成"
            aria-label="入力内容から残りの項目を自動生成"
            className="tour-ai-autofill icon-btn"
          >
            <RefreshCw size={18} className={isInferring[p.id] ? "animate-spin" : ""} />
          </button>
          <button 
            onClick={() => updateParticipant(p.id, { name: '', role: '', personality: '', hiddenPrompt: undefined, avatarUrl: undefined })}
            disabled={disabled}
            title="項目をすべてクリア"
            aria-label="項目をすべてクリア"
            className="icon-btn"
          >
            <Eraser size={18} />
          </button>
          <button 
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              saveParticipant(p);
            }}
            disabled={disabled}
            title="この参加者を保存"
            aria-label="この参加者を保存"
            className="tour-save-participant icon-btn"
          >
            <Save size={18} />
          </button>
          <button 
            onClick={() => removeParticipant(p.id)}
            disabled={disabled}
            className="icon-btn icon-btn-danger"
            title="参加者を削除"
            aria-label="参加者を削除"
          >
            <Trash2 size={18} />
          </button>
        </div>
      </div>

      {/* アバターと名前 */}
      <div className="flex gap-4 mb-4 items-start">
        {/* 左側：アバターエリア */}
        <div className="shrink-0 flex flex-col items-center gap-1.5">
          <div 
            className="fighter-avatar avatar relative"
          >
            {isGeneratingAvatar[p.id] ? (
              <div className="absolute inset-0 bg-shade/60 flex items-center justify-center z-10">
                <RefreshCw size={24} className="animate-spin text-on-dark" />
              </div>
            ) : (
              <ParticipantAvatar url={p.avatarUrl} name={p.name}>
                {p.name ? <span aria-hidden="true">{Array.from(p.name)[0]}</span>
                  : <UserCircle2 size={48} opacity={0.85} />}
              </ParticipantAvatar>
            )}
          </div>
          
          {/* アバターツール群（常時表示） */}
          <div className="flex justify-center gap-1">
            <button 
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                generateAvatar(p);
              }}
              disabled={disabled || isGeneratingAvatar[p.id]}
              title="アバターをAIで生成"
              aria-label="アバターをAIで生成"
              className="tour-ai-avatar icon-btn"
            >
              <Sparkles size={18} className={isGeneratingAvatar[p.id] ? "animate-spin" : ""} />
            </button>
            <label 
              title="画像をアップロード"
              className={`icon-btn ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
            >
              <Upload size={18} />
              <input 
                type="file"
                aria-label="画像をアップロード"
                className="sr-only"
                accept="image/*"
                disabled={disabled}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    handleAvatarUpload(p.id, file);
                  }
                }}
              />
            </label>
          </div>
        </div>

        {/* 右側：名前 */}
        <div className="flex-1 min-w-0 flex flex-col pt-1">
          <span className="field-label">名前</span>
          <AutoResizeTextarea 
            value={p.name}
            onChange={(e) => updateParticipant(p.id, { name: e.target.value })}
            disabled={disabled}
            placeholder="名前を入力..."
            rows={1}
            className={`tour-participant-name field font-display leading-snug break-words ${p.name.length >= 15 ? 'text-base' : 'text-lg sm:text-xl'}`}
          />
        </div>
      </div>

      {/* 下部：詳細情報 */}
      <div className="flex flex-col gap-3 flex-1">
        <div>
          <span className="field-label">役割</span>
          <AutoResizeTextarea 
            value={p.role}
            onChange={(e) => updateParticipant(p.id, { role: e.target.value })}
            disabled={disabled}
            placeholder="役割を入力..."
            rows={1}
            className="field"
          />
        </div>

        <div className="flex flex-col">
          <span className="field-label">性格</span>
          <AutoResizeTextarea 
            value={p.personality}
            onChange={(e) => updateParticipant(p.id, { personality: e.target.value })}
            disabled={disabled}
            placeholder="議論のスタイルや性格を入力..."
            className="field min-h-[88px]"
          />
        </div>

        {/* Which AI speaks for this person. Kept open during a debate: a speaker whose AI
            fails can be moved back to the default and the debate resumed. */}
        {!IS_DEMO && (
          <div className="card-ai">
            <label className="field-label" htmlFor={`ai-${p.id}`}>AI</label>
            <select
              id={`ai-${p.id}`}
              value={p.connectionId ?? ''}
              onChange={(e) => {
                const value = e.target.value;
                if (value === ADD_CONNECTION) { openSettings?.('connections'); return; }
                updateParticipant(p.id, { connectionId: value || undefined });
              }}
              className="field"
            >
              <option value="">{getApiKey() ? '登録したGeminiキー' : '無料のサーバー（既定）'}</option>
              {missingConnection && <option value={p.connectionId} disabled>このブラウザにない接続</option>}
              {connections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              {openSettings && <option value={ADD_CONNECTION}>＋ 接続を追加…</option>}
            </select>
            {missingConnection && <p className="field-help mt-1.5">この接続はこのブラウザにありません。既定のAIで話します。</p>}
          </div>
        )}
      </div>
    </motion.div>
  );
};
