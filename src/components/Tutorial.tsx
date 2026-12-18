import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { localState } from '../storage';
import { IS_DEMO } from '../mode';
import { useBackLayer } from '../hooks/useBackLayer';

// Coach marks over the real setup screen: the pointed-at control stays bright,
// the rest is dimmed, and a small card explains it. Whatever the person types
// or changes during the tour stays as their own data.

interface TourStep {
  target: string;
  mobileTarget?: string;
  title: string;
  body: string;
  /** Move on by itself when the highlighted control is clicked. */
  advanceOnClick?: boolean;
}

export const TOUR_STEPS: TourStep[] = [
  {
    target: '.tour-topic-input',
    title: '議題を決める',
    body: '話し合わせたいテーマをここに書きます。ジャンルを押すか「AIにお題を提案してもらう」で、AIに考えてもらうこともできます。',
  },
  {
    target: '.tour-model',
    title: '使うAIを確認する',
    body: 'キーが無いときは Cloudflare Workers AI を使います。自分の Gemini APIキーを設定に登録するとモデルを選べます。Pro には課金のあるキーが必要です。',
  },
  {
    target: '.fighter-card',
    mobileTarget: '.tour-participant-name',
    title: '参加者をつくる',
    body: '名前・役割・性格を書きます。一部だけ書いて✨を押すと残りをAIが埋めます。アイコン画像は Wikipedia で探せます。自分の Gemini APIキーがあれば画像の生成もできます。',
  },
  {
    target: '.tour-ai-add',
    title: 'AIに参加者を増やしてもらう',
    body: '議題に合う人物をAIが1人考えて加えます。下の「4人まとめてAIにおまかせ生成」で一度にそろえることもできます。',
  },
  {
    target: '.tour-moderator',
    title: '司会を決める',
    body: '司会にした人は、話を整理して次の論点を示します。押して切り替えてみてください。',
    advanceOnClick: true,
  },
  {
    target: '.tour-saved-participants',
    title: '保存した参加者を呼ぶ',
    body: 'カードの保存ボタンで残した人物は、ここからいつでも議論に呼べます。',
  },
  {
    target: '.tour-history',
    title: '履歴と設定',
    body: '過去の議論は履歴から見返したり、続きから再開したりできます。⚙ の設定では、自分のAPIキー、書き出しと読み込み、この使い方の見直しができます。',
  },
  {
    target: '.tour-start-debate',
    title: '討論を始める',
    body: '準備ができたら押します。始まったら下の入力欄から、あなたも口を挟めます。手動進行にすると1発言ずつ進みます。',
  },
  {
    target: '.tour-install',
    title: 'ホーム画面に追加',
    body: 'ここからホーム画面に追加すると、アプリのように開けます。ネットにつながっていないときも、保存した議論を見られます。',
  },
];

const SEEN_KEY = 'hasSeenTutorial';
const GAP = 12;
const EDGE = 16;
const PAD = 6;

type Rect = { top: number; left: number; width: number; height: number };

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function findTarget(selector: string): HTMLElement | null {
  const all = Array.from(document.querySelectorAll<HTMLElement>(selector));
  return all.find(el => el.getClientRects().length > 0) ?? null;
}

interface TutorialProps {
  /** The tour points at the setup screen; called when it starts elsewhere. */
  isSetupVisible: boolean;
  showSetup: () => void;
  ready: boolean;
}

export const Tutorial: React.FC<TutorialProps> = React.memo(({ isSetupVisible, showSetup, ready }) => {
  const [run, setRun] = useState(false);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [cardPos, setCardPos] = useState<{ x: number; y: number; maxHeight: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const step = TOUR_STEPS[index];
  const total = TOUR_STEPS.length - (IS_DEMO ? 1 : 0);

  const finish = useCallback(() => {
    setRun(false);
    setIndex(0);
    setRect(null);
    setCardPos(null);
    localState.setItem(SEEN_KEY, 'true');
  }, []);
  // The back button skips the tour, like Esc.
  useBackLayer('tour', run, finish);

  const goTo = useCallback((next: number) => {
    if (next >= total) return finish();
    setCardPos(null);
    setIndex(Math.max(0, next));
  }, [finish, total]);

  // First visit of the app: start on the setup screen.
  useEffect(() => {
    if (IS_DEMO || !ready || !isSetupVisible || localState.getItem(SEEN_KEY)) return;
    const timer = window.setTimeout(() => setRun(true), 500);
    return () => window.clearTimeout(timer);
  }, [ready, isSetupVisible]);

  // Settings → 使い方 starts it again from the beginning.
  useEffect(() => {
    const start = () => {
      showSetup();
      setIndex(0);
      setCardPos(null);
      window.setTimeout(() => setRun(true), 150);
    };
    window.addEventListener('start-tutorial', start);
    return () => window.removeEventListener('start-tutorial', start);
  }, [showSetup]);

  // Bring the target into view, then follow it while the page scrolls or resizes.
  useEffect(() => {
    if (!run) return;
    const locateTarget = () => findTarget(window.innerWidth < 640 && step.mobileTarget ? step.mobileTarget : step.target);
    const target = locateTarget();
    if (target) {
      const box = target.getBoundingClientRect();
      const fullyVisible = box.top >= 72 && box.bottom <= window.innerHeight - 24;
      if (!fullyVisible) target.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
    const measure = () => {
      const el = locateTarget();
      if (!el) return setRect(null);
      const box = el.getBoundingClientRect();
      setRect({ top: box.top - PAD, left: box.left - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 });
    };
    measure();
    let frame = 0;
    const onMove = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    const settle = window.setTimeout(measure, 450);
    return () => {
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
      window.clearTimeout(settle);
      cancelAnimationFrame(frame);
    };
  }, [run, step]);

  // Steps that move on when the person does the thing.
  useEffect(() => {
    if (!run || !step.advanceOnClick) return;
    const el = findTarget(step.target);
    if (!el) return;
    const onClick = () => window.setTimeout(() => goTo(index + 1), 250);
    el.addEventListener('click', onClick);
    return () => el.removeEventListener('click', onClick);
  }, [run, step, index, goTo]);

  // Place the card next to the target, inside the screen.
  useLayoutEffect(() => {
    if (!run || !cardRef.current) return;
    const card = cardRef.current;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const height = card.scrollHeight + card.offsetHeight - card.clientHeight;
    let maxHeight = vh - 2 * EDGE;
    let x = (vw - card.offsetWidth) / 2;
    let y = (vh - Math.min(height, maxHeight)) / 2;
    if (rect) {
      x = rect.left + (rect.width - card.offsetWidth) / 2;
      const below = Math.max(0, Math.min(vh, rect.top + rect.height)) + GAP;
      const above = Math.max(0, Math.min(vh, rect.top)) - GAP;
      const spaceBelow = vh - EDGE - below;
      const spaceAbove = above - EDGE;
      const width = card.offsetWidth;
      const spaceRight = vw - EDGE - (rect.left + rect.width + GAP);
      const spaceLeft = rect.left - GAP - EDGE;
      if (spaceBelow >= height) {
        maxHeight = spaceBelow;
        y = below;
      } else if (spaceAbove >= height) {
        maxHeight = spaceAbove;
        y = above - height;
      } else if (spaceRight >= width || spaceLeft >= width) {
        // A tall target leaves no room above or below: stand beside it instead,
        // level with the part of it that is on screen.
        x = spaceRight >= width ? rect.left + rect.width + GAP : rect.left - GAP - width;
        const shown = Math.min(height, maxHeight);
        const middle = (Math.max(0, rect.top) + Math.min(vh, rect.top + rect.height)) / 2;
        y = Math.min(Math.max(EDGE, middle - shown / 2), vh - EDGE - shown);
      } else {
        // No room on any side: sit over the lower edge of the target, whole, rather
        // than squeezed into a sliver.
        y = vh - EDGE - Math.min(height, maxHeight);
      }
    }
    x = Math.min(Math.max(EDGE, x), Math.max(EDGE, vw - card.offsetWidth - EDGE));
    setCardPos(prev => (prev && Math.abs(prev.x - x) < 0.5 && Math.abs(prev.y - y) < 0.5 &&
      prev.maxHeight === maxHeight ? prev : { x, y, maxHeight }));
  }, [run, rect, index]);

  // Keyboard: Esc skips, arrows move, Tab stays inside the card.
  useEffect(() => {
    if (!run) return;
    nextRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        finish();
      } else if (event.key === 'ArrowRight') {
        goTo(index + 1);
      } else if (event.key === 'ArrowLeft') {
        goTo(index - 1);
      } else if (event.key === 'Tab' && cardRef.current) {
        const focusable = Array.from(cardRef.current.querySelectorAll<HTMLElement>('button'));
        if (focusable.length === 0) return;
        const current = focusable.indexOf(document.activeElement as HTMLElement);
        event.preventDefault();
        const nextIndex = current === -1 ? 0 : (current + (event.shiftKey ? -1 : 1) + focusable.length) % focusable.length;
        focusable[nextIndex].focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [run, index, finish, goTo]);

  useEffect(() => {
    if (run) document.body.setAttribute('data-tour-active', 'true');
    else document.body.removeAttribute('data-tour-active');
    return () => document.body.removeAttribute('data-tour-active');
  }, [run]);

  if (!run) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 0;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 0;
  const hole = rect && {
    top: Math.max(0, rect.top),
    left: Math.max(0, rect.left),
    right: Math.min(vw, rect.left + rect.width),
    bottom: Math.min(vh, rect.top + rect.height),
  };

  return (
    <div className="coach" data-step={index + 1}>
      {hole ? (
        <>
          <div className="coach-block" style={{ top: 0, left: 0, width: '100%', height: hole.top }} />
          <div className="coach-block" style={{ top: hole.bottom, left: 0, width: '100%', bottom: 0 }} />
          <div className="coach-block" style={{ top: hole.top, left: 0, width: hole.left, height: hole.bottom - hole.top }} />
          <div className="coach-block" style={{ top: hole.top, left: hole.right, right: 0, height: hole.bottom - hole.top }} />
          <div className="coach-spot" style={{ top: rect!.top, left: rect!.left, width: rect!.width, height: rect!.height }} />
        </>
      ) : (
        <div className="coach-block coach-dim" style={{ inset: 0 }} />
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby="coach-title"
        aria-describedby="coach-body"
        className="coach-card"
        style={{
          transform: cardPos ? `translate(${cardPos.x}px, ${cardPos.y}px)` : undefined,
          maxHeight: cardPos?.maxHeight,
          overflowY: 'auto',
          visibility: cardPos ? 'visible' : 'hidden',
        }}
      >
        <div className="coach-head">
          <span className="coach-count" aria-label={`${total}手のうち${index + 1}手目`}>{index + 1} / {total}</span>
          <button type="button" className="coach-skip" onClick={finish}>スキップ</button>
        </div>
        <h2 id="coach-title" className="coach-title">{step.title}</h2>
        <p id="coach-body" className="coach-body">{step.body}</p>
        <div className="coach-actions">
          <button type="button" className="coach-back" onClick={() => goTo(index - 1)} disabled={index === 0}>戻る</button>
          <button ref={nextRef} type="button" className="coach-next" onClick={() => goTo(index + 1)}>
            {index === total - 1 ? 'はじめる' : '次へ'}
          </button>
        </div>
      </div>
    </div>
  );
});
