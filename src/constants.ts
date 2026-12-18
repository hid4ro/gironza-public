import { Participant } from './types';
import { IS_DEMO } from './mode';
import { demoParticipants, demoTopics } from './demo/scenarios';

export const DEFAULT_MODEL = 'gemini-3.8-flash';

export const MODEL_OPTIONS = [
  { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (推奨・標準)' },
  { value: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite (軽量・高速)' },
  { value: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro (高精度・要課金キー)' },
];

export const COLORS = [
  'bg-blue-500', 'bg-purple-500', 'bg-emerald-500',
  'bg-amber-500', 'bg-rose-500', 'bg-indigo-500',
  'bg-cyan-500', 'bg-orange-500'
];

const APP_TOPICS = [
  'AIは人類を幸福にするか？',
  'タイムマシンが完成したら、過去と未来どちらに行くべきか？',
  '完全な不老不死は人類にとって幸せか？',
  'すべての仕事がAIに代替された世界で、人間は何をすべきか？',
  '宇宙人は存在するのか？',
  'お金で買えないものは本当に存在するのか？',
  '究極の選択：一生インターネットなし vs 一生外出禁止',
  'ベーシックインカムは導入すべきか？'
];

const APP_PARTICIPANTS: Participant[] = [
  {
    id: '1',
    name: 'ソクラテス',
    role: '哲学者',
    personality: '常に問いを投げかけ、論理の矛盾を突く。謙虚だが鋭い。',
    color: 'bg-blue-500'
  },
  {
    id: '2',
    name: 'エジソン',
    role: '発明家',
    personality: '極めて楽観的で、試して確かめることを何より信じる。失敗を数えず、次の実験を熱く語る。',
    color: 'bg-rose-500'
  }
];

// The demo uses its sample topics and cast; the app keeps the original ones.
export const DEFAULT_TOPICS = IS_DEMO ? demoTopics : APP_TOPICS;
export const DEFAULT_PARTICIPANTS: Participant[] = IS_DEMO ? demoParticipants : APP_PARTICIPANTS;
