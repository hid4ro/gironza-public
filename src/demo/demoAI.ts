import type { GenerateContentParameters } from '@google/genai';
import { demoParticipants, scenarios, type DemoTurn } from './scenarios';

function promptText(contents: GenerateContentParameters['contents']): string {
  if (typeof contents === 'string') return contents.trim();
  return (Array.isArray(contents) ? contents : [contents])
    .flatMap(item => typeof item === 'object' && 'parts' in item ? (item.parts ?? []) : [item])
    .map(part => typeof part === 'string' ? part : 'text' in part ? part.text : '')
    .join('\n').trim();
}

function debateText(turn: DemoTurn) {
  const scenario = scenarios.find(({ topic }) => topic === turn.topic);
  const side = turn.isModerator || turn.role === '司会' ? 'moderator'
    : /慎重|反対/.test(turn.role) ? 'caution' : 'support';
  const reply = turn.userMessage?.trim().replace(/\s+/g, ' ');
  const quote = reply ? `「${reply.slice(0, 80)}${reply.length > 80 ? '…' : ''}」という発言を受けて、` : '';
  if (!scenario) {
    const perspectives = {
      support: 'まず小さく試し、効果があるかを確かめる方法を考えたいです。',
      caution: '影響を受ける人と、問題が起きたときに見直せる条件を確かめたいです。',
      moderator: '期待する効果と懸念を挙げ、双方が合意できる判断基準を整理しましょう。',
    };
    return quote + `「${turn.topic}」について、${perspectives[side]}`;
  }
  const lines = scenario[side];
  if (reply) {
    const responses = {
      support: `試行で「${scenario.check}」も確かめましょう。結果を見て実施範囲を決めたいです。`,
      caution: `「${scenario.check}」を先に確かめたいです。基準を満たさなければ試行を見直しましょう。`,
      moderator: `「${scenario.check}」を次の確認事項に加えます。どの結果なら案を続けられるか整理しましょう。`,
    };
    return quote + responses[side];
  }
  return lines[turn.closing ? lines.length - 1 : turn.previousTurns % lines.length];
}

function fixedText(prompt: string) {
  const topic = prompt.match(/^[ \t]*(?:テーマ:|議論のテーマ:)[ \t]+(.+)$/m)?.[1]
    ?? prompt.match(/^[ \t]*お題：「(.+)」$/m)?.[1];
  const scenario = scenarios.find(item => item.topic === topic);
  const check = scenario?.check ?? '提案の効果と影響を比較できるか';
  const takeaway = scenario?.moderator[1] ?? '期待される効果と、導入時の負担が主な論点です。';

  if (prompt.startsWith('以下の議論の「ここまでのまとめ」')) {
    return `### ここまでの議論の要点\n${takeaway}\n\n### 次に確かめる点\n- ${check}`;
  }
  if (prompt.startsWith('以下の議論の最終的なまとめ')) {
    const proposals = scenario ? `\n\n### 両案の整理\n- 推進派：${scenario.support[2]}\n- 慎重派：${scenario.caution[2]}` : '';
    return `### 議論のまとめ\n${scenario?.moderator[2] ?? takeaway}${proposals}\n\n### 次の確認事項\n- ${check}`;
  }
  if (prompt.startsWith('以下の議論のお題')) return scenario?.observer ?? '試行の担当者';
  if (prompt.startsWith('あなたはディベートのファシリテーター')) {
    return scenario?.idea ?? '提案を一部で試す場合、どの結果を見て続行するか決めませんか？';
  }
  if (prompt.startsWith('面白くて白熱')) {
    const seed = Number(prompt.match(/ランダムシード: (\d+)/)?.[1] ?? 0);
    return scenarios[seed % scenarios.length].topic;
  }

  const observer = {
    name: 'ナイチンゲール', role: '検証役', personality: `看護師で統計家。「${check}」を確かめるため、比べる条件を提案する。`,
    hiddenPrompt: '試行前に評価項目と見直し条件を決める。',
  };
  if (prompt.startsWith('以下の参加者情報')) {
    const read = (label: string) => prompt.match(new RegExp(`^ +${label}: (.*)$`, 'm'))?.[1];
    const name = read('名前');
    const role = read('役割');
    return JSON.stringify({
      ...observer,
      name: name && name !== '(未入力)' ? name : observer.name,
      role: role && role !== '(未入力)' ? role : observer.role,
    });
  }
  if (prompt.startsWith('議論のテーマ:')) {
    if (/^ +現在の参加者:/m.test(prompt)) return JSON.stringify(observer);
    return JSON.stringify([
      ...demoParticipants.map(({ name, role, personality, isModerator }) => ({
        name, role, personality, isModerator: !!isModerator, hiddenPrompt: personality,
      })),
      { ...observer, isModerator: false },
    ]);
  }
  return '固定応答デモ';
}

export class DemoAI {
  readonly models = {
    generateContent: async ({ contents, config }: GenerateContentParameters): Promise<any> => {
      await new Promise<void>(resolve => setTimeout(resolve, 600));
      const prompt = promptText(contents);
      if (prompt.startsWith('A high-quality, professional close-up face portrait')) {
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="128" height="128" rx="24" fill="#dbeafe"/><circle cx="64" cy="47" r="22" fill="#1e40af"/><rect x="25" y="77" width="78" height="41" rx="20" fill="#1e40af"/></svg>';
        return { candidates: [{ finishReason: 'STOP', content: { parts: [{ inlineData: {
          mimeType: 'image/svg+xml', data: btoa(svg),
        } }] } }] };
      }
      const instruction = config?.systemInstruction;
      if (typeof instruction === 'string' && instruction.startsWith('{')) {
        return { text: debateText(JSON.parse(instruction)), mode: 'fallback' };
      }
      return { text: fixedText(prompt) };
    },
  };
}
