import { useEffect, useState } from 'react';

/**
 * Looks only: a value that appears once it has held for `delayMs`, and clears at once.
 * Short "thinking" spells (a quick reply, the demo's scripted pause) then never
 * flash the next-speaker tally, tag or log row on and off.
 */
export function useSettled<T>(value: T, delayMs: number, empty: T): T {
  const [settled, setSettled] = useState<T>(empty);
  useEffect(() => {
    if (value === empty) {
      setSettled(empty);
      return;
    }
    const timer = window.setTimeout(() => setSettled(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs, empty]);
  return value === empty ? empty : settled;
}
