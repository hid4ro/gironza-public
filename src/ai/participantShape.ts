const fieldLimits = {
  name: 40,
  role: 80,
  personality: 400,
  hiddenPrompt: 2000,
} as const;

type ParticipantFields = Record<keyof typeof fieldLimits, string>;
type ParticipantDraft = ParticipantFields & { isModerator: boolean };

const fields = Object.keys(fieldLimits) as (keyof ParticipantFields)[];

function isParticipantObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readParticipantUpdates(value: unknown): Partial<ParticipantFields> | null {
  if (!isParticipantObject(value)) return null;

  const updates: Partial<ParticipantFields> = {};
  for (const field of fields) {
    if (!(field in value)) continue;
    const text = value[field];
    if (typeof text !== 'string') return null;
    const trimmed = text.trim();
    if (trimmed) updates[field] = trimmed.slice(0, fieldLimits[field]);
  }

  return Object.keys(updates).length > 0 ? updates : null;
}

export function readParticipantDraft(value: unknown): ParticipantDraft | null {
  if (!isParticipantObject(value)) return null;
  if ('isModerator' in value && typeof value.isModerator !== 'boolean') return null;

  const updates = readParticipantUpdates(value);
  if (!updates) return null;
  const { name, role, personality, hiddenPrompt } = updates;
  if (!name || !role || !personality || !hiddenPrompt) return null;

  return { name, role, personality, hiddenPrompt, isModerator: value.isModerator === true };
}

export function readParticipantDrafts(value: unknown): ParticipantDraft[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;

  const drafts: ParticipantDraft[] = [];
  for (const item of value.slice(0, 4)) {
    const draft = readParticipantDraft(item);
    if (!draft) return null;
    drafts.push(draft);
  }
  return drafts;
}
