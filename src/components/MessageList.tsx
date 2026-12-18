import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Play, RefreshCw, Sparkles, Plus, Copy } from 'lucide-react';
import Markdown from 'react-markdown';
import { DebateState, Participant } from '../types';
import { MessageBubble } from './MessageBubble';
import { speakerSides, speakerSlots } from '../speakers';
import { pageRange, useOnAirCaption } from '../onAirCaption';

interface MessageListProps {
  state: DebateState;
  isUserResponding: boolean;
  isSummarizing: boolean;
  continueDebate: (turns: number) => void;
  generateSummary: () => void;
  startNewDebate: () => void;
  onAvatarClick: (participant: Participant) => void;
  /** Who is being generated now (looks only: their super waits on the stage). */
  generatingSpeakerId?: string | null;
  /** Looks only: false holds back the thinking row until the wait has lasted a moment. */
  showThinkingRow?: boolean;
  /** Looks only: how many remarks the log shows (never ahead of the monitor while the debate runs). */
  logCount?: number;
  /** Looks only: the remark on the monitor, marked in the log. */
  onAirIndex?: number;
}

export const MessageList: React.FC<MessageListProps> = ({
  state,
  isUserResponding,
  isSummarizing,
  continueDebate,
  generateSummary,
  startNewDebate,
  onAvatarClick,
  generatingSpeakerId,
  showThinkingRow = true,
  logCount = state.messages.length,
  onAirIndex = state.messages.length - 1,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const visible = useMemo(() => logCount >= state.messages.length ? state.messages : state.messages.slice(0, logCount), [state.messages, logCount]);
  // A remark still waiting for the monitor means someone has already answered: no thinking row yet.
  const caughtUp = onAirIndex >= state.messages.length - 1;
  const colours = speakerSlots(state.participants);
  const sides = speakerSides(state.participants);
  const thinker = !isUserResponding ? state.participants.find(p => p.id === generatingSpeakerId) : undefined;
  const thinkerSide = thinker?.isModerator ? 'moderator' : sides.get(thinker?.id ?? '') === 'right' ? 'right' : 'left';

  const caption = useOnAirCaption();
  // Scrolling by hand stops the follow for a while, the way a lyrics view does; it then comes back.
  const pausedUntil = useRef(0);
  const [resume, setResume] = useState(0);

  // Follows the monitor: the page on air is highlighted and kept near the top of the log.
  // A remark that is not captioned (a summary, a finished debate) is shown from its start.
  useEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    const highlights = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
    const HighlightClass = (globalThis as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
    const showing = caption && visible.some(m => m.id === caption.messageId) ? caption : null;
    const bubble = showing && document.querySelector<HTMLElement>(`#msg-${CSS.escape(showing.messageId)} .studio-bubble`);
    const range = showing && bubble ? pageRange(bubble, showing) : null;
    if (highlights && HighlightClass) {
      if (range && showing!.pages.length > 1) highlights.set('onair-now', new HighlightClass(range));
      else highlights.delete('onair-now');
    }
    if (Date.now() < pausedUntil.current) return;

    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const lastShown = visible[visible.length - 1];
    // Between remarks (someone is thinking, or it is the user's turn) the log shows its end,
    // with the thinking row under the last remark. A summary or a finished debate shows its start.
    const waiting = !showing && (state.isDebating || isUserResponding) && !state.isFinished && lastShown?.participantId !== 'system';
    if (waiting) {
      box.scrollTo({ top: box.scrollHeight, behavior: smooth ? 'smooth' : 'instant' });
      return;
    }
    const boxTop = box.getBoundingClientRect().top;
    const latest = showing ? document.getElementById(`msg-${showing.messageId}`) : lastShown ? document.getElementById(`msg-${lastShown.id}`) : null;
    if (!latest) {
      box.scrollTop = box.scrollHeight;
      return;
    }
    const messageTop = latest.getBoundingClientRect().top - boxTop + box.scrollTop - 8;
    let target = messageTop;
    const lineTop = range ? range.getBoundingClientRect().top - boxTop + box.scrollTop : null;
    if (lineTop !== null && showing!.index > 0) target = Math.max(messageTop, lineTop - box.clientHeight * 0.3);
    // On the remark's last page, go as far down as the page allows: the thinking row of whoever
    // speaks next sits under the remark, and it shows while the page stays in view.
    if (showing && showing.messageId === lastShown?.id && showing.index >= showing.pages.length - 1) {
      const keepInView = (lineTop ?? messageTop + 8) - 8;
      target = Math.max(target, Math.min(box.scrollHeight - box.clientHeight, keepInView));
    }
    box.scrollTo({ top: Math.max(0, target), behavior: smooth ? 'smooth' : 'instant' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caption, visible, state.isFinished, state.summary, state.isDebating, state.pendingMessage, isUserResponding, caughtUp, resume]);

  useEffect(() => () => {
    (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights?.delete('onair-now');
  }, []);

  const pauseFollow = () => {
    pausedUntil.current = Date.now() + 6000;
    window.clearTimeout(resumeTimer.current);
    resumeTimer.current = window.setTimeout(() => setResume(n => n + 1), 6100);
  };
  const resumeTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(resumeTimer.current), []);

  return (
    <div 
      ref={scrollRef}
      tabIndex={0}
      aria-label="発言履歴"
      onWheel={pauseFollow}
      // Grabbing the scrollbar: the press lands on the scrolling box itself, not on a remark.
      onPointerDown={e => { if (e.target === e.currentTarget) pauseFollow(); }}
      onTouchMove={pauseFollow}
      onKeyDown={e => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) pauseFollow(); }}
      className="studio-transcript min-h-0 overflow-y-auto relative"
    >
      <div className="studio-log">
        <AnimatePresence initial={false}>
          {state.messages.length === 0 && !state.isDebating && !isUserResponding && (
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-col items-center justify-center h-full text-center gap-2 text-studio-muted my-12"
            >
              <div className="w-14 h-14 rounded-full bg-studio-3 grid place-items-center mb-2">
                <Sparkles size={22} className="text-studio-ink" />
              </div>
              <p className="text-studio-ink font-bold">まだ議論は始まっていません</p>
              <p className="text-sm">下の入力欄から意見を投じるか、<br/>操作帯から次の発言に進めます。</p>
            </motion.div>
          )}
          {visible.map((msg, index) => {
            const participant = state.participants.find(p => p.id === msg.participantId);
            const isLatest = index === onAirIndex;
            return (
              <MessageBubble key={msg.id} msg={msg} participant={participant} isLatest={isLatest} onAvatarClick={onAvatarClick}
                speaker={colours.get(msg.participantId)} seatSide={sides.get(msg.participantId) === 'right' ? 'right' : 'left'} />
            );
          })}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          {((state.isDebating && !state.isFinished) || isUserResponding) && !state.pendingMessage && caughtUp && showThinkingRow && (
            <motion.div 
              key="thinking-indicator"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className={thinker ? 'studio-message studio-pending' : 'studio-pending-room'}
              data-side={thinker ? thinkerSide : undefined}
              data-speaker={thinker ? colours.get(thinker.id) : undefined}
            >
              {thinker && <span className="avatar msg-avatar" aria-hidden="true">{Array.from(thinker.name)[0]}</span>}
              <div className={thinker ? 'studio-message-body' : undefined}>
              {thinker && (
                <div className="msg-super">
                  <span className="msg-name">{thinker.name}</span>
                </div>
              )}
              <div className="studio-thinking">
                <span className="tally" data-tally="thinking" aria-hidden="true" />
                <span>{isUserResponding ? 'あなたの意見を反映中...' : 'AIが思考中...'}</span>
              </div>
              </div>
            </motion.div>
          )}

        </AnimatePresence>

        {state.isFinished && visible.length === state.messages.length && (
          <motion.div 
            id="finish-block"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className={`studio-endcard ${state.summary ? 'mt-8' : ''}`}
          >
            <div className="text-center space-y-1.5">
              <h3 className="text-xl mx-auto">
                {state.summary ? "議論は終了しました" : "議論が一時停止・終了しました"}
              </h3>
              <p className="text-sm text-studio-muted">
                {state.summary ? "引き続き自由に発言して質問などを続けることができます" : "設定された発言数に達しました"}
              </p>
            </div>

            <div className="flex flex-wrap justify-center gap-3 items-center">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-bold text-studio-muted mr-1">延長:</span>
                <button 
                  onClick={() => continueDebate(state.participants.length)}
                  className="btn btn-outline btn-sm tabular-nums"
                >
                  +{state.participants.length}
                </button>
                <button 
                  onClick={() => continueDebate(state.participants.length * 2)}
                  className="btn btn-outline btn-sm tabular-nums"
                >
                  +{state.participants.length * 2}
                </button>
                <button 
                  onClick={() => continueDebate(state.participants.length * 4)}
                  className="btn btn-outline btn-sm tabular-nums"
                >
                  +{state.participants.length * 4}
                </button>
              </div>
              
              {!state.summary ? (
                <button 
                  onClick={generateSummary}
                  disabled={isSummarizing}
                  className="btn btn-solid"
                >
                  {isSummarizing ? <RefreshCw size={16} className="animate-spin" /> : <Sparkles size={16} />}
                  議論を終了してまとめる
                </button>
              ) : (
                <div className="flex flex-wrap justify-center gap-3">
                  <button 
                    onClick={() => {
                      navigator.clipboard.writeText(state.summary || '');
                      const btn = document.getElementById('copy-summary-btn-text');
                      if (btn) {
                        const originalText = btn.innerText;
                        btn.innerText = 'コピーしました！';
                        setTimeout(() => btn.innerText = originalText, 2000);
                      }
                    }}
                    className="btn btn-outline"
                  >
                    <Copy size={16} />
                    <span id="copy-summary-btn-text">要約をコピー</span>
                  </button>
                  <button 
                    onClick={startNewDebate}
                    className="btn btn-solid"
                  >
                    <Plus size={16} /> 新しい議論を開始する
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );
};
