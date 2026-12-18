import React, { useState, useEffect } from 'react';
import { DEFAULT_TOPICS, MODEL_OPTIONS } from '../constants';
import { localState } from '../storage';
import { IS_DEMO } from '../mode';
import { getApiKey, type SettingsSection } from '../hooks/useApiKey';
import { demoParticipants } from '../demo/scenarios';
import { DemoNotice } from '../demo/DemoNotice';
import { InstallButton } from './InstallHelp';
import { motion, AnimatePresence } from 'motion/react';
import { Play, Plus, Settings, Sparkles, RefreshCw, History, Save, Copy, Eraser, X, FolderOpen } from 'lucide-react';
import { DebateState, Participant } from '../types';
import { ParticipantCard } from './ParticipantCard';
import { speakerSlots } from '../speakers';
import { READING_SPEED } from '../onAirQueue';
import AutoResizeTextarea from './AutoResizeTextarea';

interface SetupPanelProps {
  state: DebateState;
  setState: React.Dispatch<React.SetStateAction<DebateState>>;
  hasProgress: boolean;
  isSuggestingTopic: boolean;
  isSuggestingUserRole: boolean;
  isSuggestingOne: boolean;
  isSuggestingFour: boolean;
  isInferring: Record<string, boolean>;
  isGeneratingAvatar: Record<string, boolean>;
  suggestTopic: (hint?: string) => void;
  suggestUserRole: (topic: string) => void;
  startDebate: () => void;
  startNewDebate: () => void;
  cloneDebate: () => void;
  openSettings: (section?: SettingsSection) => void;
  saveToHistory: () => void;
  addParticipant: () => void;
  addAiSuggestedParticipant: () => void;
  generateFourParticipants: (hint: string) => void;
  updateParticipant: (id: string, updates: Partial<Participant>) => void;
  removeParticipant: (id: string) => void;
  inferParticipantDetails: (p: Participant) => void;
  saveParticipant: (p: Participant) => void;
  generateAvatar: (p: Participant) => void;
  handleAvatarUpload: (id: string, file: File) => void;
  setShowHistory: (v: boolean) => void;
  setShowSavedParticipants: (v: boolean) => void;
  setIsSettingUp: (v: boolean) => void;
}

const SUGGESTION_GENRES = [
  "トレンド", "テクノロジー", "恋愛", "食べ物", "仕事", "哲学", "エンタメ", "究極の選択", "社会問題", "くだらない", "デスゲーム", "パラドックス", "思考実験"
];

export const SetupPanel: React.FC<SetupPanelProps> = ({
  state, setState, hasProgress, isSuggestingTopic, isSuggestingUserRole, isSuggestingOne, isSuggestingFour, isInferring, isGeneratingAvatar,
  suggestTopic, suggestUserRole, startDebate, startNewDebate, cloneDebate, openSettings, saveToHistory,
  addParticipant, addAiSuggestedParticipant, generateFourParticipants, updateParticipant, removeParticipant,
  inferParticipantDetails, saveParticipant, generateAvatar, handleAvatarUpload,
  setShowHistory, setShowSavedParticipants, setIsSettingUp
}) => {
  const [topicHint, setTopicHint] = useState("");
  const [fourParticipantsHint, setFourParticipantsHint] = useState("");
  const [showFourParticipantsForm, setShowFourParticipantsForm] = useState(false);
  const [customGenres, setCustomGenres] = useState<string[]>([]);
  const [showModelNotice, setShowModelNotice] = useState(false);

  useEffect(() => {
    const saved = localState.getItem('custom_genres');
    if (saved) {
      try {
        setCustomGenres(JSON.parse(saved));
      } catch (e) {
        console.error('Failed to parse custom genres', e);
      }
    }
  }, []);

  const speakers = speakerSlots(state.participants);

  return (
    <div className="studio-setup relative">
      <div className="setup-shell">
        <header className="setup-header">
          <motion.h1 
            initial={false}
            animate={{ opacity: 1, y: 0 }}
          >
            Gironza
          </motion.h1>
          <div className="tour-top-nav">
            <nav className="setup-tools">
              <button 
                onClick={() => {
                  saveToHistory();
                  const btn = document.getElementById('top-save-btn-icon');
                  if (btn) {
                    btn.classList.add('text-success');
                    setTimeout(() => btn.classList.remove('text-success'), 1000);
                  }
                }}
                className="icon-btn"
                title="現在の状態を履歴に保存"
                aria-label="現在の状態を履歴に保存"
              >
                <Save id="top-save-btn-icon" size={20} />
              </button>
              <button 
                onClick={() => setShowHistory(true)}
                className="tour-history icon-btn"
                title="履歴を表示"
                aria-label="履歴を表示"
              >
                <History size={20} />
              </button>
              <div className="divider" />
              <button 
                onClick={startNewDebate}
                className="icon-btn"
                title="新しい議論を開始"
                aria-label="新しい議論を開始"
              >
                <Plus size={20} />
              </button>
              <button 
                onClick={() => openSettings()}
                className="icon-btn"
                title="設定"
                aria-label="設定"
              >
                <Settings size={20} />
              </button>
              <InstallButton />
            </nav>
          </div>
        </header>

        <div className="cue-sheet">
        <section className="cue-row">
          <h2 className="cue-title">議題</h2>
          <div className="cue-body">
          {IS_DEMO && (
            <div className="studio-topics" role="group" aria-label="サンプルの議題">
              {DEFAULT_TOPICS.map(topic => (
                <button key={topic} type="button" aria-pressed={state.topic === topic} disabled={hasProgress}
                  onClick={() => setState(prev => ({ ...prev, topic, participants: demoParticipants }))}>
                  {topic}
                </button>
              ))}
            </div>
          )}
          <div className="flex justify-between items-end gap-2 mb-1.5 min-h-11">
            <label className="field-label mb-0">
              議論のテーマ
            </label>
            {state.topic && !hasProgress && (
              <button
                onClick={() => setState(prev => ({ ...prev, topic: '' }))}
                className="icon-btn"
                title="テーマをクリア"
                aria-label="テーマをクリア"
              >
                <Eraser size={18} />
              </button>
            )}
          </div>
          <AutoResizeTextarea 
            value={state.topic}
            onChange={(e) => {
              setState(prev => ({ ...prev, topic: e.target.value }));
            }}
            disabled={hasProgress}
            className={`tour-topic-input field ${state.topic.length >= 25 ? 'text-lg md:text-xl' : 'text-xl md:text-2xl'} break-words`}
            placeholder="テーマを入力してください"
            rows={1}
          />
          <div className="hint-row mt-3">
            <input
              type="text"
              value={topicHint}
              onChange={(e) => setTopicHint(e.target.value)}
              disabled={hasProgress}
              placeholder="ジャンルやキーワード (任意)"
              className="field sm:flex-1"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isSuggestingTopic) {
                  e.preventDefault();
                  suggestTopic(topicHint);
                }
              }}
            />
            <div className="actions">
              <button
                onClick={() => {
                  const trimmed = topicHint.trim();
                  if (trimmed && !customGenres.includes(trimmed) && !SUGGESTION_GENRES.includes(trimmed)) {
                    const newGenres = [...customGenres, trimmed];
                    setCustomGenres(newGenres);
                    localState.setItem('custom_genres', JSON.stringify(newGenres));
                  }
                }}
                disabled={!topicHint.trim() || hasProgress}
                className="btn btn-outline"
                title="このキーワードをタグとして登録"
              >
                <Plus size={16} /> 登録
              </button>
              <button 
                onClick={() => suggestTopic(topicHint)}
                disabled={isSuggestingTopic || hasProgress}
                className="btn btn-outline"
              >
                {isSuggestingTopic ? <RefreshCw size={16} className="animate-spin" /> : <Sparkles size={16} />}
                AIにお題を提案してもらう
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 mt-3">
            {SUGGESTION_GENRES.map(genre => (
              <button
                key={genre}
                onClick={() => {
                  setTopicHint(genre);
                  suggestTopic(genre);
                }}
                disabled={isSuggestingTopic || hasProgress}
                className="chip"
              >
                {genre}
              </button>
            ))}
            {customGenres.map(genre => (
              <div key={genre} className="chip-pair">
                <button
                  onClick={() => {
                    setTopicHint(genre);
                    suggestTopic(genre);
                  }}
                  disabled={isSuggestingTopic || hasProgress}
                >
                  {genre}
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    const newGenres = customGenres.filter(g => g !== genre);
                    setCustomGenres(newGenres);
                    localState.setItem('custom_genres', JSON.stringify(newGenres));
                  }}
                  disabled={hasProgress}
                  className="text-muted hover:text-error"
                  title="削除"
                  aria-label="削除"
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
          </div>
        </section>

        {/* 基本設定 */}
        <section className="cue-row">
          <h2 className="cue-title">進め方</h2>
          <div className="cue-body">
          <div className="grid grid-cols-1 md:grid-cols-6 gap-x-8 gap-y-6">
            <div className="md:col-span-3">
              <label className="field-label">
                AIモデル
              </label>
              {IS_DEMO || getApiKey() ? (
                <select
                  value={state.model}
                  onChange={(e) => {
                    if (IS_DEMO) {
                      setShowModelNotice(true);
                      return;
                    }
                    setState(prev => ({ ...prev, model: e.target.value }));
                  }}
                  className="tour-model field"
                >
                  {MODEL_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              ) : (
                <p className="tour-model field field-static">Cloudflare Workers AI</p>
              )}
              {showModelNotice && <DemoNotice className="mt-2" />}
            </div>

            <div className="md:col-span-3">
              <label className="field-label">
                ユーザーの役割（介入時の立場）
              </label>
              <div className="flex gap-2">
                <input 
                  type="text" 
                  value={state.userRole || '観客'}
                  onChange={(e) => setState(prev => ({ ...prev, userRole: e.target.value }))}
                  disabled={hasProgress}
                  placeholder="例：観客、神様、司会者"
                  className="field flex-1"
                />
                <button 
                  onClick={() => suggestUserRole(state.topic)}
                  disabled={isSuggestingUserRole || !state.topic.trim() || hasProgress}
                  className="icon-btn icon-btn-framed"
                  title="お題から役割を自動生成"
                  aria-label="お題から役割を自動生成"
                >
                  {isSuggestingUserRole ? <RefreshCw size={18} className="animate-spin" /> : <Sparkles size={18} />}
                </button>
              </div>
              <p className="field-help mt-1.5">
                議論に介入する際、AIからどのように扱われるかを設定します。
              </p>
            </div>

            <div className="md:col-span-2">
              <label className="field-label flex justify-between">
                <span>最大発言数</span>
                <span className="cue-figure">{state.maxTurns}回</span>
              </label>
              <input 
                type="range" 
                min="2"
                max="50"
                step="1"
                value={state.maxTurns}
                onChange={(e) => setState(prev => ({ ...prev, maxTurns: parseInt(e.target.value) || 2 }))}
                className="w-full cursor-pointer"
              />
              <div className="flex justify-between text-xs text-muted mt-0.5">
                <span>短い (2)</span>
                <span>長い (50)</span>
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="field-label flex justify-between">
                <span>発言の間隔</span>
                <span className="cue-figure">{state.turnDelay / 1000}秒</span>
              </label>
              <input 
                type="range" 
                min="1"
                max="30"
                step="1"
                value={state.turnDelay / 1000}
                onChange={(e) => setState(prev => ({ ...prev, turnDelay: parseInt(e.target.value) * 1000 }))}
                className="w-full cursor-pointer"
              />
              <div className="flex justify-between text-xs text-muted mt-0.5">
                <span>速い (1s)</span>
                <span>ゆっくり (30s)</span>
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="field-label flex justify-between">
                <span>読む速さ</span>
                <span className="cue-figure">{state.readingSpeed.toFixed(2)}秒/字</span>
              </label>
              <input
                type="range"
                min={READING_SPEED.min}
                max={READING_SPEED.max}
                step={READING_SPEED.step}
                value={state.readingSpeed}
                aria-label="読む速さ"
                onChange={(e) => setState(prev => ({ ...prev, readingSpeed: Math.round(parseFloat(e.target.value) * 100) / 100 }))}
                className="w-full cursor-pointer"
              />
              <div className="flex justify-between text-xs text-muted mt-0.5">
                <span>速い (0.05s)</span>
                <span>ゆっくり (0.30s)</span>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-5 border-t border-rule flex">
            <label className="toggle cursor-pointer">
              <input 
                type="checkbox" 
                checked={state.isManualProgression || false}
                onChange={(e) => setState(prev => ({ ...prev, isManualProgression: e.target.checked }))}
                className="sr-only"
              />
              <span className="switch" aria-hidden="true" />
              <span>手動進行モード（1発言ごとに手動で次へ進む）</span>
            </label>
          </div>
          </div>
        </section>

        {/* 参加者設定 */}
        <section className="cue-row">
          <h2 className="cue-title">
            話者
            <small>参加者設定 ({state.participants.length}名)</small>
          </h2>
          <div className="cue-body">

          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <button 
              onClick={addParticipant}
              disabled={hasProgress}
              className="add-btn"
            >
              <Plus size={18} /> 
              <span>手動<span className="hidden sm:inline">で追加</span></span>
            </button>
            <button 
              onClick={() => setShowSavedParticipants(true)}
              disabled={hasProgress}
              className="tour-saved-participants add-btn"
            >
              <FolderOpen size={18} /> 
              <span>読込<span className="hidden sm:inline"> (保存済)</span></span>
            </button>
            <button 
              onClick={addAiSuggestedParticipant}
              disabled={isSuggestingOne || hasProgress}
              className="tour-ai-add add-btn"
            >
              <Sparkles size={18} className={isSuggestingOne ? "animate-pulse" : ""} /> 
              <span>AI生成<span className="hidden sm:inline"> (1人)</span></span>
            </button>
          </div>

          {!hasProgress && (
            <div className="disclosure mt-3">
              <button
                onClick={() => setShowFourParticipantsForm(!showFourParticipantsForm)}
                disabled={isSuggestingFour}
                className="w-full flex items-center justify-between gap-2 whitespace-nowrap text-ink font-bold text-[0.9375rem] disabled:opacity-70"
              >
                <span className="flex items-center gap-2">
                  {isSuggestingFour ? (
                    <>
                      <RefreshCw size={18} className="animate-spin" />
                      4人の参加者を生成中...
                    </>
                  ) : (
                    <>
                      <Sparkles size={18} /> 4人まとめてAIにおまかせ生成
                    </>
                  )}
                </span>
                {!isSuggestingFour && (
                  <span className="text-xl leading-none text-ink-2" aria-hidden="true">{showFourParticipantsForm ? '−' : '＋'}</span>
                )}
              </button>
              
              <AnimatePresence>
                {showFourParticipantsForm && !isSuggestingFour && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                  >
                    {/* Not overflow-hidden: the fade only changes opacity, and clipping cut the
                        sides off the focus ring of the hint field. */}
                    <div className="pt-1 pb-3 space-y-3">
                      <p className="text-sm text-ink-2">
                        お題に合わせて、議論を白熱させる4人の参加者を一気に生成します。アバターも自動生成されます。
                      </p>
                      <div>
                        <label className="field-label">どんな参加者にしてほしい？</label>
                        <input
                          type="text"
                          value={fourParticipantsHint}
                          onChange={(e) => setFourParticipantsHint(e.target.value)}
                          placeholder="例: 全員歴史上の人物、動物など (空欄でも可)"
                          className="field"
                        />
                      </div>
                      <button
                        onClick={() => {
                          generateFourParticipants(fourParticipantsHint);
                          setShowFourParticipantsForm(false);
                        }}
                        disabled={isSuggestingFour}
                        className="btn btn-solid w-full"
                      >
                        {isSuggestingFour ? <RefreshCw size={16} className="animate-spin" /> : <Sparkles size={16} />}
                        生成開始
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          <div className="roster-grid mt-5">
            <AnimatePresence mode="popLayout">
              {state.participants.map((p) => (
                <ParticipantCard 
                  key={p.id}
                  p={p}
                  speaker={speakers.get(p.id)}
                  isInferring={isInferring}
                  isGeneratingAvatar={isGeneratingAvatar}
                  updateParticipant={updateParticipant}
                  removeParticipant={removeParticipant}
                  inferParticipantDetails={inferParticipantDetails}
                  saveParticipant={saveParticipant}
                  generateAvatar={generateAvatar}
                  handleAvatarUpload={handleAvatarUpload}
                  openSettings={openSettings}
                  disabled={hasProgress}
                />
              ))}
            </AnimatePresence>
          </div>
          </div>
        </section>
        </div>
      </div>

        {/* 行動欄（下に固定） */}
        <div className="setup-actionbar">
          {hasProgress ? (
            <>
              <motion.button 
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                onClick={() => setIsSettingUp(false)}
                className="btn btn-solid btn-lg"
              >
                <Play size={18} fill="currentColor" />
                議論を再開する
              </motion.button>
              <motion.button 
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                onClick={cloneDebate}
                className="btn btn-outline btn-lg"
              >
                <Copy size={18} />
                設定をコピーして新規開始
              </motion.button>
            </>
          ) : (
            <button 
              onClick={startDebate}
              className="tour-start-debate tour-start-debate-mobile btn btn-primary btn-lg"
            >
              <Play size={20} fill="currentColor" />
              討論を始める
            </button>
          )}
        </div>
    </div>
  );
};
