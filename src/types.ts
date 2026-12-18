declare global {
  interface Window {
    aistudio?: {
      hasSelectedApiKey: () => Promise<boolean>;
      openSelectKey: () => Promise<void>;
    };
  }
}

export interface Participant {
  id: string;
  name: string;
  role: string;
  personality: string;
  hiddenPrompt?: string;
  color: string;
  avatarUrl?: string;
  isModerator?: boolean;
  /** The speaker's own AI (src/ai/connections.ts). Only the id: the key stays in this browser. */
  connectionId?: string;
}

export interface Message {
  id: string;
  participantId: string;
  participantName: string;
  content: string;
  mode?: 'ai' | 'fallback';
  /** The display name of the speaker's own AI, when one wrote this line (never a key or URL). */
  aiLabel?: string;
  timestamp: number;
}

export interface DebateSession {
  id: string;
  topic: string;
  participants: Participant[];
  messages: Message[];
  timestamp: number;
  currentTurnIndex: number;
  maxTurns?: number;
  model: string;
  summary?: string;
  userRole?: string;
  pendingMessage?: Message | null;
}

export interface DebateState {
  sessionId: string;
  topic: string;
  participants: Participant[];
  messages: Message[];
  isDebating: boolean;
  currentTurnIndex: number;
  maxTurns: number;
  turnDelay: number;
  /** Seconds per character a remark stays on the monitor (読む速さ). Older saves have none: the default applies. */
  readingSpeed: number;
  isWaitingForUserAction: boolean;
  history: DebateSession[];
  model: string;
  summary?: string;
  isFinished: boolean;
  error?: string;
  isManualProgression?: boolean;
  pendingMessage?: Message | null;
  userRole?: string;
}
