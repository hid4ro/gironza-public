import React from 'react';
import { Play, Copy, Trash2, X, History } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { DebateSession } from '../types';

interface HistoryModalProps {
  showHistory: boolean;
  setShowHistory: (v: boolean) => void;
  history: DebateSession[];
  loadSession: (session: DebateSession) => void;
  deleteSession: (id: string) => void;
  copySettingsFromSession: (session: DebateSession) => void;
}

export const HistoryModal = ({
  showHistory, setShowHistory,
  history, loadSession, deleteSession, copySettingsFromSession
}: HistoryModalProps) => {
  return (
    <AnimatePresence>
      {showHistory && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="modal-overlay z-[100]"
          onClick={() => setShowHistory(false)}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="履歴"
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="modal max-w-2xl max-h-[85dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head shrink-0">
              <h2><History size={20} /> 議論の履歴</h2>
              <button onClick={() => setShowHistory(false)} aria-label="閉じる" className="icon-btn"><X size={20} /></button>
            </div>
            
            <div className="flex-1 overflow-y-auto space-y-2.5 -mr-2 pr-2">
              {history.length === 0 ? (
                <div className="text-center py-12 text-muted">
                  <History size={44} className="mx-auto mb-4 opacity-30" />
                  <p>議論の履歴はありません。</p>
                  <p className="text-sm mt-2">議論を開始すると、ここに保存されます。</p>
                </div>
              ) : (
                history.map(session => (
                  <div key={session.id} className="list-row flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                    <div className="min-w-0 w-full sm:flex-1 sm:w-auto">
                      <h4 className="font-bold text-base leading-snug line-clamp-2" title={session.topic}>{session.topic}</h4>
                      <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                        <p className="text-sm text-muted tabular-nums mr-1">{new Date(session.timestamp).toLocaleString('ja-JP', { hourCycle: 'h23' })}</p>
                        <span className="badge">
                          {session.participants.length}名
                        </span>
                        <span className="badge">
                          {session.messages.length}発言
                        </span>
                      </div>
                    </div>
                    <div className="flex gap-2 shrink-0 w-full sm:w-auto justify-end">
                      <button 
                        onClick={() => { loadSession(session); setShowHistory(false); }} 
                        title="この議論を開く"
                        aria-label="この議論を開く"
                        className="btn btn-solid flex-1 sm:flex-none"
                      >
                        <Play size={15} fill="currentColor" /> 再開
                      </button>
                      <button 
                        onClick={() => { copySettingsFromSession(session); setShowHistory(false); }} 
                        title="設定をコピーして新しく始める"
                        aria-label="設定をコピーして新しく始める"
                        className="btn btn-outline flex-1 sm:flex-none"
                      >
                        <Copy size={16} /> コピー
                      </button>
                      <button 
                        onClick={() => deleteSession(session.id)} 
                        title="削除"
                        aria-label="削除"
                        className="icon-btn icon-btn-danger"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
