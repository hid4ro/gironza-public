// What an account keeps in the cloud: the same three things the backup file holds.
// API keys, AI connections, the consent answer and the tutorial flag stay on the device.
import type { DebateSession, DebateState, Participant } from '../types';

export type StoredDebate = Partial<Omit<DebateState, 'isDebating' | 'error'>>;

export interface Workspace {
  debate_state: StoredDebate | null;
  saved_participants: Participant[];
  custom_genres: string[];
}


const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

/** Accepts what came from storage or the cloud and gives a workspace with every field in place. */
export function normalizeWorkspace(value: unknown): Workspace {
  const source = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  let debate = source.debate_state;
  if (typeof debate === 'string') {
    try { debate = JSON.parse(debate); } catch { debate = null; }
  }
  let genres = source.custom_genres;
  if (typeof genres === 'string') {
    try { genres = JSON.parse(genres); } catch { genres = []; }
  }
  return {
    debate_state: debate && typeof debate === 'object' ? (debate as StoredDebate) : null,
    saved_participants: list<Participant>(source.saved_participants),
    custom_genres: list<unknown>(genres).filter((genre): genre is string => typeof genre === 'string'),
  };
}

/** True when there is something worth keeping: a past debate, a saved speaker or an added genre. */
export function hasContent(workspace: Workspace): boolean {
  return list(workspace.debate_state?.history).length > 0
    || list(workspace.debate_state?.messages).length > 0
    || workspace.saved_participants.length > 0
    || workspace.custom_genres.length > 0;
}

function unionById<T extends { id: string }>(base: T[], preferred: T[]): T[] {
  const items = new Map(base.map(item => [item.id, item]));
  for (const item of preferred) items.set(item.id, item);
  return [...items.values()];
}

/**
 * Combines two workspaces without losing either side's debates, saved speakers or genres.
 * `preferred` wins where both have the same item, and its current setup (topic, speakers,
 * the debate on screen) is the one kept. History stays newest first.
 */
export function mergeWorkspaces(other: Workspace, preferred: Workspace): Workspace {
  const otherDebate = other.debate_state;
  const preferredDebate = preferred.debate_state;
  let debate: StoredDebate | null = preferredDebate ?? otherDebate;
  if (otherDebate && preferredDebate) {
    const history = unionById<DebateSession>(list(otherDebate.history), list(preferredDebate.history))
      .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
    debate = { ...preferredDebate, history };
  }
  return {
    debate_state: debate,
    saved_participants: unionById(other.saved_participants, preferred.saved_participants),
    custom_genres: [...new Set([...other.custom_genres, ...preferred.custom_genres])],
  };
}

export const sameWorkspace = (a: Workspace, b: Workspace) => JSON.stringify(a) === JSON.stringify(b);
