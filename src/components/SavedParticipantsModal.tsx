import { ParticipantAvatar } from './ParticipantAvatar';
import React from 'react';
import { FolderOpen, X, UserCircle2, Plus, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Participant } from '../types';
import { preferredSpeaker } from '../speakers';

interface SavedParticipantsModalProps {
  showSavedParticipants: boolean;
  setShowSavedParticipants: (v: boolean) => void;
  savedParticipants: Participant[];
  addSavedParticipant: (p: Participant) => void;
  deleteSavedParticipant: (id: string) => void;
}

export const SavedParticipantsModal = ({
  showSavedParticipants, setShowSavedParticipants,
  savedParticipants, addSavedParticipant, deleteSavedParticipant
}: SavedParticipantsModalProps) => {
  return (
    <AnimatePresence>
      {showSavedParticipants && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="modal-overlay z-[100]"
          onClick={() => setShowSavedParticipants(false)}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="保存された参加者"
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="modal max-w-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <h2><FolderOpen size={20} /> 保存された参加者</h2>
              <button onClick={() => setShowSavedParticipants(false)} aria-label="閉じる" className="icon-btn"><X size={20} /></button>
            </div>
            
            <div className="space-y-2.5 max-h-[60vh] overflow-y-auto -mr-2 pr-2">
              {savedParticipants.length === 0 ? (
                <div className="text-center py-12 text-muted">
                  <UserCircle2 size={44} className="mx-auto mb-4 opacity-30" />
                  <p>保存された参加者はいません。</p>
                  <p className="text-sm mt-2">参加者カードの保存ボタンから追加できます。</p>
                </div>
              ) : (
                savedParticipants.map(p => (
                  <div key={p.id} className="list-row flex flex-wrap justify-between items-center gap-3">
                    <div className="flex items-center gap-3 min-w-0 flex-1 basis-40">
                      <div data-speaker={preferredSpeaker(p.color)} className="avatar w-12 h-12 text-lg">
                        <ParticipantAvatar url={p.avatarUrl} name={p.name}>
                          <span>{Array.from(p.name)[0]}</span>
                        </ParticipantAvatar>
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-base truncate">{p.name}</div>
                        <div className="text-sm text-muted truncate">{p.role}</div>
                      </div>
                    </div>
                    <div className="flex gap-1.5 shrink-0 ml-auto">
                      <button 
                        onClick={() => {
                          addSavedParticipant(p);
                          setShowSavedParticipants(false);
                        }} 
                        className="btn btn-solid"
                      >
                        <Plus size={16} /> 追加
                      </button>
                      <button 
                        onClick={() => deleteSavedParticipant(p.id)} 
                        className="icon-btn icon-btn-danger"
                        title="削除"
                        aria-label="削除"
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
