// Looks only: when the programme monitor cuts from one remark to the next.
// The debate keeps its own pace (turn delay, generation); the monitor shows
// each remark for its reading time, holds it while the next one is still
// being written, and lets later remarks wait their turn in a queue.

/** Seconds per character the monitor gives a remark: the 読む速さ setting. */
export const READING_SPEED = { min: 0.05, max: 0.3, step: 0.01, fallback: 0.1 } as const;

/** A saved value, or the default when it is missing or not a number (older saves have none). */
export function readingSpeedOrDefault(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return READING_SPEED.fallback;
  const clamped = Math.min(READING_SPEED.max, Math.max(READING_SPEED.min, value));
  return Math.round(clamped * 100) / 100;
}

/** A remark as the caption sets it: no markdown emphasis, Japanese lines joined, one line. */
export function captionText(raw: string): string {
  return raw
    .replace(/\*\*|__/g, '')
    .replace(/(^|[^*])\*(?!\*)/g, '$1')
    .replace(/\s*\n+\s*/g, '\n')
    .replace(/([^\x00-\x7F])\n(?=[^\x00-\x7F])/g, '$1')
    .replace(/\n/g, ' ')
    .trim();
}

/** How long a remark stays on the monitor at least: its characters times the reading speed. */
export function readingTimeMs(content: string, secondsPerChar: number): number {
  return Array.from(captionText(content)).length * secondsPerChar * 1000;
}

/** The viewer's own line and a summary go on air the moment they exist: someone just asked for them. */
export const cutsAtOnce = (line: { participantId: string }) => line.participantId === 'user' || line.participantId === 'system';

export interface CutInput {
  /** Every remark the debate has, in order. */
  lines: { participantId: string; content: string }[];
  /** How many of them the monitor has shown; the last of these is on air. */
  shown: number;
  /** When the remark on air went up (ms). */
  since: number;
  now: number;
  secondsPerChar: number;
  /** Show at least this many at once: the 次の発言 button was pressed (押した＝読み終わった). */
  flushTo?: number;
}

/**
 * The monitor's next step: `shown` is what to show now; `wait` is how long
 * until the remark on air has been read (null: nothing is waiting, so hold).
 */
export function planCut({ lines, shown, since, now, secondsPerChar, flushTo = 0 }: CutInput): { shown: number; wait: number | null } {
  const available = lines.length;
  if (shown >= available) return { shown: available, wait: null };

  let target = Math.min(available, flushTo);
  for (let index = shown; index < available; index++) if (cutsAtOnce(lines[index])) target = index + 1;
  if (target > shown) return { shown: target, wait: null };

  // Nothing on air yet: the first remark goes up as soon as it exists.
  if (shown === 0) return { shown: 1, wait: null };

  const left = readingTimeMs(lines[shown - 1].content, secondsPerChar) - (now - since);
  if (left <= 0) return { shown: shown + 1, wait: null };
  return { shown, wait: left };
}
