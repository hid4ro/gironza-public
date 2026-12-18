import type { Participant } from './types';

// Looks only: which of the six speaker colours (tokens --color-speaker-1..6) a
// participant wears, and which side of the stage they speak from.

const SPEAKER_COUNT = 6;

/** The saved Tailwind colour names, mapped to the nearest speaker colour. */
const PREFERRED: Record<string, number> = {
  'bg-blue-500': 1,
  'bg-rose-500': 2,
  'bg-emerald-500': 3,
  'bg-amber-500': 4,
  'bg-purple-500': 5,
  'bg-cyan-500': 6,
  'bg-indigo-500': 5,
  'bg-orange-500': 4,
};

export function preferredSpeaker(color?: string): number {
  return (color && PREFERRED[color]) || 1;
}

/** One colour per participant, in seat order, so no two share a colour (up to six). */
export function speakerSlots(participants: Participant[]): Map<string, number> {
  const slots = new Map<string, number>();
  let used = new Set<number>();
  for (const person of participants) {
    if (used.size >= SPEAKER_COUNT) used = new Set();
    let slot = preferredSpeaker(person.color);
    while (used.has(slot)) slot = (slot % SPEAKER_COUNT) + 1;
    used.add(slot);
    slots.set(person.id, slot);
  }
  return slots;
}

/** Debaters alternate left and right by seat; the moderator sits in the middle. */
export function speakerSides(participants: Participant[]): Map<string, 'left' | 'right' | 'moderator'> {
  const sides = new Map<string, 'left' | 'right' | 'moderator'>();
  let seat = 0;
  for (const person of participants) {
    if (person.isModerator) sides.set(person.id, 'moderator');
    else sides.set(person.id, seat++ % 2 === 0 ? 'left' : 'right');
  }
  return sides;
}
