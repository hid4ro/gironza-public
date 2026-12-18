import React from 'react';
import { motion } from 'motion/react';
import { Sparkles, RefreshCw } from 'lucide-react';
import { Message } from '../types';
import AutoResizeTextarea from './AutoResizeTextarea';
import { IS_DEMO } from '../mode';

interface UserInputBarProps {
  userMessage: string;
  setUserMessage: (v: string) => void;
  isUserResponding: boolean;
  isInputFocused: boolean;
  setIsInputFocused: (v: boolean) => void;
  stopDebate: () => void;
  handleUserSpeak: () => void;
  isDebating: boolean;
  generateInterventionIdea: () => void;
  isGeneratingIdea: boolean;
  isFinished: boolean;
  summary?: string;
}

export const UserInputBar: React.FC<UserInputBarProps> = ({
  userMessage,
  setUserMessage,
  isUserResponding,
  isInputFocused,
  setIsInputFocused,
  stopDebate,
  handleUserSpeak,
  isDebating,
  generateInterventionIdea,
  isGeneratingIdea,
  isFinished,
  summary,
}) => {
  return (
    <div id="tutorial-input" className="shrink-0 relative z-20">
      <div>
        <div className="composer">
          <AutoResizeTextarea 
            rows={1}
            aria-label="わたしの発言"
            value={userMessage}
            onChange={(e) => {
              setUserMessage(e.target.value);
            }}
            onFocus={() => {
              setIsInputFocused(true);
              if (IS_DEMO || isDebating) stopDebate();
            }}
            onBlur={() => setIsInputFocused(false)}
            onKeyDown={(e) => {
              // IME変換中（isComposing）は送信しない
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                // モバイル端末（タッチデバイス）の場合は改行を許可し、PCの場合は送信する
                const isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
                if (!isTouchDevice) {
                  e.preventDefault();
                  handleUserSpeak();
                }
              }
            }}
            placeholder={
              isUserResponding 
                ? "AIが応答中..." 
                : isFinished && summary
                  ? "自由に発言できます"
                  : "意見を入力"
            }
            disabled={isUserResponding || isGeneratingIdea}
            className="disabled:opacity-60"
          />
          <button 
            onClick={generateInterventionIdea}
            disabled={isGeneratingIdea || isUserResponding}
            className="icon-btn"
            title="AIに介入のアイデアを提案してもらう"
            aria-label="AIに介入のアイデアを提案してもらう"
          >
            {isGeneratingIdea ? <RefreshCw size={20} className="animate-spin" /> : <Sparkles size={20} />}
          </button>
          <button 
            aria-label="送る"
            title="意見を送信"
            onClick={handleUserSpeak}
            disabled={!userMessage.trim() || isUserResponding || isGeneratingIdea}
            className="btn btn-primary"
          >
            送る
          </button>
        </div>
        {IS_DEMO && (
          <p className="mt-1.5 px-1 text-xs leading-snug text-studio-muted">入力した文に、デモの固定応答が返ります。</p>
        )}
      </div>
    </div>
  );
};
