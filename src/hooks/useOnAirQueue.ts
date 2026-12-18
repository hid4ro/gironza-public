import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Message } from '../types';
import { planCut } from '../onAirQueue';

/**
 * Looks only: how many of the debate's remarks the monitor (and the log under
 * it) has shown. Remarks that arrive while the one on air is still being read
 * wait in line; see planCut. `resetKey` changes when a different debate is
 * opened, or the debate screen is entered again: then everything already said
 * is shown at once, never replayed.
 */
export function useOnAirQueue(messages: Message[], secondsPerChar: number, resetKey: string) {
  const [view, setView] = useState(() => ({ key: resetKey, shown: messages.length, since: Date.now() }));
  const flushTo = useRef(0);
  const [tick, setTick] = useState(0);

  // A new debate or a fresh entry: show what is there, with no queue behind it.
  let current = view;
  if (view.key !== resetKey) {
    current = { key: resetKey, shown: messages.length, since: Date.now() };
    flushTo.current = 0;
    setView(current);
  }

  useLayoutEffect(() => {
    if (current.key !== resetKey) return;
    const plan = planCut({ lines: messages, shown: current.shown, since: current.since, now: Date.now(), secondsPerChar, flushTo: flushTo.current });
    if (plan.shown !== current.shown) setView({ key: resetKey, shown: plan.shown, since: Date.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, current, secondsPerChar, tick, resetKey]);

  // The remark on air is still being read: look again when its time is up.
  useEffect(() => {
    if (current.key !== resetKey) return;
    const plan = planCut({ lines: messages, shown: current.shown, since: current.since, now: Date.now(), secondsPerChar, flushTo: flushTo.current });
    if (plan.shown !== current.shown || plan.wait === null) return;
    const timer = window.setTimeout(() => setTick(value => value + 1), plan.wait + 16);
    return () => window.clearTimeout(timer);
  }, [messages, current, secondsPerChar, tick, resetKey]);

  /** 次の発言 was pressed: show everything up to `count` now, without waiting. */
  const flush = useCallback((count: number) => {
    flushTo.current = Math.max(flushTo.current, count);
    setTick(value => value + 1);
  }, []);

  return { shown: Math.min(current.shown, messages.length), flush };
}
