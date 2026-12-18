import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

// Looks only: when a debate goes on air, its topic is shown once as a large
// title card, then moves into the header. Skipped under reduced motion.

const shown = new Set<string>();
const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const EASE_IN_OUT = 'cubic-bezier(0.65, 0, 0.35, 1)';
const HOLD = 1100;

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function TitleCard({ topic, sessionId, targetRef }: {
  topic: string;
  sessionId: string;
  targetRef: RefObject<HTMLHeadingElement | null>;
}) {
  const [active, setActive] = useState(() => !!topic.trim() && !shown.has(sessionId) && !reducedMotion());
  const groundRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLParagraphElement>(null);

  useLayoutEffect(() => {
    if (!active) return;
    const ground = groundRef.current;
    const text = textRef.current;
    const target = targetRef.current;
    if (!ground || !text || !target) { setActive(false); return; }
    shown.add(sessionId);
    target.dataset.cued = 'true';
    const running: Animation[] = [];
    running.push(text.animate(
      [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }],
      { duration: 380, easing: EASE_OUT, fill: 'both' },
    ));
    const timer = window.setTimeout(() => {
      const from = text.getBoundingClientRect();
      const to = target.getBoundingClientRect();
      const scale = parseFloat(getComputedStyle(target).fontSize) / parseFloat(getComputedStyle(text).fontSize);
      const moved = `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${scale})`;
      const move = text.animate(
        [{ transform: 'none', opacity: 1 }, { transform: moved, opacity: 1, offset: 0.78 }, { transform: moved, opacity: 0 }],
        { duration: 560, easing: EASE_IN_OUT, fill: 'both' },
      );
      running.push(move);
      running.push(ground.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, delay: 120, easing: EASE_IN_OUT, fill: 'both' }));
      running.push(target.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: 420, fill: 'both' }));
      move.finished.then(() => {
        delete target.dataset.cued;
        setActive(false);
      }, () => {});
    }, HOLD);
    return () => {
      window.clearTimeout(timer);
      running.forEach(animation => animation.cancel());
      delete target.dataset.cued;
    };
  }, [active, sessionId, targetRef]);

  if (!active) return null;
  return (
    <div className="title-card" aria-hidden="true">
      <div ref={groundRef} className="title-card-ground" />
      <p ref={textRef} className="title-card-text">{topic}</p>
    </div>
  );
}
