import { ParticipantAvatar } from './ParticipantAvatar';
import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, UserCircle2, Shield } from 'lucide-react';
import { Participant } from '../types';
import { preferredSpeaker } from '../speakers';

interface ProfileModalProps {
  participant: Participant | null;
  onClose: () => void;
  /** Speaker colour 1..6 (looks only). */
  speaker?: number;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({ participant, onClose, speaker }) => {
  return (
    <AnimatePresence>
      {participant && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="modal-overlay z-50"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            className="modal max-w-md overflow-hidden relative p-0 sm:p-0"
            role="dialog"
            aria-modal="true"
            aria-label="参加者プロフィール"
            onClick={e => e.stopPropagation()}
          >
            <button
              onClick={onClose}
              aria-label="プロフィールを閉じる"
              className="icon-btn absolute top-3 right-3 z-10"
            >
              <X size={20} />
            </button>

            <div className="p-6 sm:p-8">
              <div className="flex flex-col items-center text-center mb-6">
                <div data-speaker={speaker ?? preferredSpeaker(participant.color)} className="relative mb-4">
                <div className="avatar w-24 h-24 sm:w-28 sm:h-28 text-4xl">
                  <ParticipantAvatar url={participant.avatarUrl} name={participant.name}>
                    <span>{Array.from(participant.name)[0]}</span>
                  </ParticipantAvatar>
                </div>
                  {participant.isModerator && (
                    <div className="absolute -bottom-1 -right-1 grid place-items-center w-9 h-9 rounded-full bg-ink text-on-dark border-[3px] border-paper-2">
                      <Shield size={16} />
                    </div>
                  )}
                </div>
                <h2 className="text-2xl text-ink mb-2">
                  {participant.name}
                </h2>
                <div className="badge text-sm px-3.5 py-0.5">
                  {participant.role}
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <h3 className="field-label">
                    性格・特徴
                  </h3>
                  <div className="bg-paper-3 p-4 rounded-[10px]">
                    <p className="text-base text-ink leading-relaxed whitespace-pre-wrap">
                      {participant.personality}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
