import React, { useState, useRef, useEffect } from 'react';
import { HarmCategory, HarmBlockThreshold, ThinkingLevel } from '@google/genai';
import { DebateState, DebateSession, Message, Participant } from '../types';
import { DEFAULT_PARTICIPANTS, DEFAULT_TOPICS, DEFAULT_MODEL } from '../constants';
import { IS_DEMO } from '../mode';
import { pickDemoTopic, type DemoTurn } from '../demo/scenarios';
import { hasUnsavedDebateSetup, mentionsParticipant, nextAddressedParticipant } from '../debateRules';
import type { AIClient } from './useApiKey';
import { AIUnavailableError, describeAIError, SUGGESTION_FAILURE_MESSAGE } from '../ai/errors';
import { clientFor, getConnection } from '../ai/connections';

interface UseDebateActionsProps {
  state: DebateState;
  setState: React.Dispatch<React.SetStateAction<DebateState>>;
  getAI: () => Promise<AIClient | null>;
  setIsSettingUp: React.Dispatch<React.SetStateAction<boolean>>;
  /** How many remarks the monitor has put on air (useOnAirQueue). The next remark is not
   * generated before the last one is on air, so the debate never runs ahead of the screen. */
  onAirShownRef?: React.MutableRefObject<number>;
}

export const useDebateActions = ({
  state, setState, getAI, setIsSettingUp, onAirShownRef
}: UseDebateActionsProps) => {
  const [generatingSpeakerId, setGeneratingSpeakerId] = useState<string | null>(null);
  const [isSuggestingTopic, setIsSuggestingTopic] = useState(false);
  const [isSuggestingUserRole, setIsSuggestingUserRole] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const stateRef = useRef<DebateState>(state);
  const debateLoopRef = useRef<boolean>(false);
  const loopIdRef = useRef<number>(0);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stopDebate();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (state.isDebating && debateLoopRef.current) {
      runDebateLoop();
    }
  }, [state.isDebating]);

  const generateResponse = async (participant: Participant, history: Message[], turnsLeft: number) => {
    // A speaker with their own AI in this browser talks through it (the person chose that
    // provider by entering their key, so there is no consent question). An id this browser
    // does not know falls back to the default AI.
    const connection = IS_DEMO ? undefined : getConnection(participant.connectionId);
    const ai = connection ? clientFor(connection) : await getAI();
    if (!ai) return null;
    const model = stateRef.current.model || DEFAULT_MODEL;

    const otherParticipants = stateRef.current.participants
      .filter(p => p.id !== participant.id)
      .map(p => p.name)
      .join('、');

    const isClosing = turnsLeft <= Math.max(2, stateRef.current.participants.length);

    const moderatorInstruction = participant.isModerator ? `
      あなたは【司会者】です。完全に中立な進行役に徹してください。以下の点を【絶対遵守】してください：
      - 自分の意見、主張、価値判断は一切述べないでください。
      - 参加者の発言を整理し、議論の要点をまとめることに専念してください。
      - 議論を進行させ、話題を転換したり、参加者に話を振ったりしてください。
      - あなたの役割は、参加者が円滑に議論できるようにサポートすることだけです。
    ` : '';

    const closingInstruction = isClosing ? `
      【重要】議論は終盤に差し掛かっています。
      これまでの議論を踏まえ、自分の立場から結論に向けたまとめや、最終的な主張を行ってください。
      新しい複雑な論点を提示するのではなく、議論を明確に収束させてください。
      もし議論のテーマが「誰か一人を選ぶ」「最終的な結論を出す」といった決定を求めている場合、絶対に曖昧にせず、誰/何を選ぶのかあなたの最終的な結論をはっきりと宣言してください。
      また、議論の終盤だからといって、キャラクターの「決め台詞」や「お決まりのフレーズ」を無理やりねじ込まないでください。不自然な繰り返しは避けてください。
    ` : '';

    // 最近発言していない人を特定する
    const recentSpeakers = history.slice(-3).map(m => m.participantName);
    const unspokenOthers = stateRef.current.participants
      .filter(p => p.id !== participant.id && !recentSpeakers.includes(p.name))
      .map(p => p.name);

    const unspokenInstruction = unspokenOthers.length > 0
      ? `\n        - 【重要】議論を広げるため、最近発言していない ${unspokenOthers.join('さん、')}さん のいずれかに話を振ることを強く推奨します。直前に発言した人ばかりと会話しないでください。`
      : '';

    // 直近の発言で自分宛てのメンションがあるかチェック（自分が最後に発言した以降のメッセージ）
    let isMentioned = false;
    let mentionedMessage = '';

    for (let i = history.length - 1; i >= 0; i--) {
      const msg = history[i];
      if (msg.participantId === participant.id) break; // 自分が発言したところまで遡ったら終了
      if (mentionsParticipant(msg.content, participant)) {
        isMentioned = true;
        mentionedMessage = msg.content;
        break;
      }
    }

    const isTwoParticipants = stateRef.current.participants.length === 2;
    const isLastMessageFromOther = history.length > 0 && history[history.length - 1].participantId !== participant.id && history[history.length - 1].participantId !== 'user';

    const replyInstruction = isMentioned
      ? `\n        - 【最重要】直近であなた（${participant.name}）が名指しで話を振られています（「${mentionedMessage.substring(0, 30)}...」）。必ずその問いかけや意見に対して直接答えてください。絶対に無視しないでください。`
      : (isTwoParticipants && isLastMessageFromOther)
      ? `\n        - 【最重要】相手からの直前の発言（「${history[history.length - 1].content.substring(0, 30)}...」）に対して、必ず直接的な返答や反論から発言を始めてください。無視して自分の話を展開しないでください。`
      : `\n        - 直前の発言者の意見を無視せず、対話を成立させてください。質問や同意を求められた場合は必ず答えてください。`;

    // ループ防止のプロンプト追加
    const recentSpeakersList = history.slice(-4).map(m => m.participantId);
    const isLooping = recentSpeakersList.length >= 4 && new Set(recentSpeakersList).size === 2;
    const loopInstruction = isLooping && stateRef.current.participants.length > 2
      ? `\n        - 【警告】現在、特定の2人だけで会話が続いてしまっています。必ず他の参加者（${unspokenOthers.join('さん、')}さんなど）に意見を求めて、議論の輪を広げてください。`
      : '';

    const isLastMessageFromUser = history.length > 0 && history[history.length - 1].participantId === 'user';
    const recentUserMessage = history.slice(-5).reverse().find(m => m.participantId === 'user');

    let userInstruction = '';
    const userRoleStr = stateRef.current.userRole || '観客';
    if (isLastMessageFromUser) {
      userInstruction = `\n        - 【最重要指令】直前の発言はユーザー（役割: ${userRoleStr}）からのものです：「${history[history.length - 1].content}」。このユーザーの発言に対して、あなたのキャラクターとして真っ先に反応し、直接答えてください。絶対に無視しないでください。`;
    } else if (recentUserMessage) {
      userInstruction = `\n        - 【重要】最近ユーザー（役割: ${userRoleStr}）から「${recentUserMessage.content}」という発言がありました。このユーザーの意見や問いかけを無視せず、議論に取り入れてください。`;
    }

    let summaryInstruction = '';
    if (stateRef.current.summary) {
      summaryInstruction = `\n        - 【重要】すでに議論は一度まとめられています。以下の「まとめ」を踏まえた上で、さらに議論を深める、あるいは新しい視点を提供するような発言をしてください。\n        まとめ：\n${stateRef.current.summary}`;
    }

    // 自己反復防止のプロンプト追加
    const myPastMessages = history.filter(m => m.participantId === participant.id);
    let repetitionInstruction = '';
    if (myPastMessages.length > 0) {
      const myLastMessage = myPastMessages[myPastMessages.length - 1].content;
      repetitionInstruction = `\n        - 【自己反復の厳禁】あなたは前回「${myLastMessage.substring(0, 30)}...」と発言しました。これと同じ主張、理由、言い回しを繰り返すのは絶対にやめてください。必ず「他者の意見への具体的な反論」「全く新しい根拠の提示」「別の参加者への新たな質問」のいずれかを行い、議論のフェーズを進めてください。`;
    }

    // The demo passes stable turn metadata to its responder instead of the long instruction.
    const demoTurn: DemoTurn = {
      topic: stateRef.current.topic,
      role: participant.role,
      isModerator: participant.isModerator,
      previousTurns: history.filter(message => message.participantId === participant.id).length,
      userMessage: isLastMessageFromUser ? recentUserMessage?.content : undefined,
      closing: turnsLeft === 1,
    };
    const systemInstruction = IS_DEMO ? JSON.stringify(demoTurn) : `
      あなたは「${participant.name}」というキャラクターとして議論に参加してください。
      あなたの役割は「${participant.role}」です。
      性格・特徴: ${participant.personality}
      ${participant.hiddenPrompt ? `裏設定（重要）: ${participant.hiddenPrompt}` : ''}

      【絶対遵守のルール】
      1. 議論のテーマ「${stateRef.current.topic}」から絶対に逸脱しないでください。常にテーマに沿った発言を心がけてください。
      2. 【厳守】特定の相手（直前に話した人など）と2人だけで会話のキャッチボールを続けるのは絶対にやめてください。まだ発言していない人や、しばらく発言していない人に意図的に話を振ってください。
      3. 【重要】議論のテーマがエッジの効いたもの（デスゲーム、思考実験、極論など）であっても、テーマに沿った発言を全力で行ってください。キャラクターとして完全に没入してください。

      【キャラクターの解像度と知識レベル】
      - 原作が存在するキャラクターや実在の人物である場合、その原作の知識、口調、人間関係、価値観を極めて忠実に再現してください。
      - 【最重要】一人称（俺、僕、私、オラ、ワシ、アタシなど）、二人称（お前、あんた、貴様など）、口調、語尾、口癖を原作通りに完璧に再現してください。設定に書かれていなくても、一般的な知識として知られている場合はそれに従ってください。
      - そのキャラクターの「頭の良さ（知能レベル、論理的思考力、語彙力）」を正確に反映してください。天才キャラなら高度な語彙と論理を、アホの子なら直感的で拙い言葉遣いを徹底してください。
      - サブカルチャーや専門的な話題、アングラな話題であっても、そのキャラクターが持っているはずの知識レベルに合わせて自然に言及・反応してください。

      現在の参加者リスト: ${stateRef.current.participants.map(p => p.name).join('、')}

      これまでの議論の流れを読み、自分のキャラクターに忠実な発言をしてください。
      他の参加者の意見に反論したり、同意したり、新しい視点を提示したりしてください。

      ${moderatorInstruction}
      ${closingInstruction}

      【発言のガイドライン】：
      - 話を振る相手は、必ず上記の参加者リストに存在する人物（${otherParticipants}）${recentUserMessage ? '、またはユーザー' : ''}だけにしてください。
      - リストにいない架空の人物（Aさん、田中さんなど）に話を振ることは厳禁です。${unspokenInstruction}${replyInstruction}${loopInstruction}
      - 【重要】他の参加者を呼ぶ時は、必ずしもリストのフルネームをそのまま使う必要はありません。相手が有名人やキャラクターであればネットで調べて一般的な愛称や略称を使用し、さらにあなた自身のキャラクターの性格や相手との関係性に合わせた自然な呼び方（「お前」「あんた」「〇〇先生」「〇〇くん」「〇〇氏」など）を自由に使ってください。
      - 【重要】ユーザー（役割: ${userRoleStr}）に言及する際は、「ユーザー」というメタな呼び方は避け、あなたのキャラクターから見た自然な呼び方（「マスター」「プロデューサー」「神様」「あんた」「〇〇さん」など）を使用してください。
      ${userInstruction}${summaryInstruction}
      - 発言は短く簡潔に（150〜200文字程度）まとめてください。
      - 【最重要】文字数制限よりも、文が途中で切れないこと、最後まで自然に言い切ることを最優先してください。絶対に文の途中で出力を停止しないでください。
      - 「Output:」や「発言：」などのプレフィックスは一切不要です。発言内容のみを出力してください。
      - 自分の名前を名乗る必要はありません。
      - 敬語や口調はキャラクターに合わせてください。ただし、キャラクターの「決め台詞」や「口癖」を毎回の発言で無理に繰り返すのは不自然になるため避けてください。
      - 前の発言者の意見を無視せず、対話を成立させてください。
      - 同じ主張を繰り返さず、議論を前進させてください。${repetitionInstruction}
    `;

    const historyText = history.map(msg => `${msg.participantName}: ${msg.content}`).join('\n\n');
    const prompt = history.length === 0
      ? `議論を開始してください。テーマは「${stateRef.current.topic}」です。`
      : `これまでの議論：\n${historyText}\n\n次はあなたの番です。発言してください。`;

    let response;
    try {
      response = await ai.models.generateContent({
        model,
        contents: [{ parts: [{ text: prompt }] }],
        config: {
          systemInstruction,
          maxOutputTokens: 4096,
          temperature: 0.9,
          safetySettings: [
            { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
            { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE }
          ]
        }
      });
    } catch (err: any) {
      // Fallback to gemini-3.8-flash if selected model failed with permission denied or not available
      const errMsg = String(err?.message || err);
      if (!connection && model !== 'gemini-3.8-flash' && (errMsg.includes('denied') || errMsg.includes('PERMISSION_DENIED') || errMsg.includes('403') || errMsg.includes('not found'))) {
        console.warn(`Model ${model} failed, falling back to gemini-3.8-flash:`, err);
        response = await ai.models.generateContent({
          model: 'gemini-3.8-flash',
          contents: [{ parts: [{ text: prompt }] }],
          config: {
            systemInstruction,
            maxOutputTokens: 4096,
            temperature: 0.9,
            safetySettings: [
              { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
              { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
              { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
              { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE }
            ]
          }
        });
      } else {
        throw err;
      }
    }

    let text = response.text?.trim();
    if (!text) throw new Error("Empty debate response");
    text = text.replace(/^(Output|発言|内容)[:：]\s*/i, '');

    const mode: Message['mode'] = IS_DEMO ? 'fallback' : undefined;
    return { content: text, mode, aiLabel: connection?.name };
  };

  const suggestUserRole = async (topic: string) => {
    setIsSuggestingUserRole(true);
    try {
      const ai = await getAI();
      if (!ai) return;
      
      const prompt = `
        以下の議論のお題に対して、ユーザー（観客や介入者）がどのような立場で参加すると最も面白くなるか、役割（役職や立場）を1つだけ提案してください。
        お題：「${topic}」
        
        例：
        - お題が「アイドル」なら「プロデューサー」や「熱狂的ファン」
        - お題が「裁判」なら「裁判長」や「傍聴人」
        - お題が「学校」なら「生徒会長」や「風紀委員」
        - お題が「神学」なら「創造主」や「迷える子羊」
        
        出力は役割の名前（10文字以内）のみにしてください。「〜として」などの装飾は不要です。
      `;

      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          safetySettings: [
            { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
            { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE }
          ]
        }
      });
      
      const suggested = response.text?.trim() || "";
      if (!suggested) throw new Error("Empty role suggestion");
      setState(prev => ({ ...prev, userRole: suggested }));
    } catch (error) {
      const message = error instanceof AIUnavailableError && error.reason === 'quota'
        ? error.message
        : SUGGESTION_FAILURE_MESSAGE;
      setState(prev => ({ ...prev, error: message }));
    } finally {
      setIsSuggestingUserRole(false);
    }
  };

  const suggestTopic = async (hint?: string) => {
    if (IS_DEMO && hint?.trim()) {
      setState(prev => {
        const topic = pickDemoTopic(hint, prev.topic);
        return topic ? { ...prev, topic, error: undefined }
          : { ...prev, error: 'デモで選べるお題は固定です。サンプルのお題から選んでください。' };
      });
      return;
    }
    setIsSuggestingTopic(true);
    try {
      const ai = await getAI();
      if (!ai) return;
      
      const randomSeed = Math.floor(Math.random() * 1000000);
      let prompt = `面白くて白熱しそうなディベートのお題を1つだけ提案して。（ランダムシード: ${randomSeed} - 毎回必ず違うユニークなお題を出力すること）\n`;
      prompt += "※「きのこたけのこ論争」や「ストローの穴の数」「目玉焼きの調味料」「犬派猫派」などのありきたりで有名なテーマは絶対に避けて、誰も思いつかないような斬新なテーマにしてください。\n";

      if (hint) {
        prompt += `\n以下のジャンルやキーワード、条件に関連するお題にしてください：\n「${hint}」\n`;
        if (hint === "デスゲーム") {
          prompt += "※参加者自身がデスゲームのプレイヤーとなり、生き残るための選択やルールの解釈、誰を犠牲にするかなどを議論させるような、緊迫感のあるお題にしてください。\n";
        } else if (hint === "テクノロジー") {
          prompt += "※AIの進化、AGIの出現、ロボティクス、メタバース、宇宙開発、量子コンピュータなど、最新のテクノロジーがもたらす未来の倫理や社会の変化に関する刺激的なお題にしてください。\n";
        } else if (hint === "パラドックス") {
          prompt += "※テセウスの船やタイムトラベルの矛盾など、論理的な矛盾や直感に反する結論を導く「パラドックス」をお題にしてください。\n";
        } else if (hint === "思考実験") {
          prompt += "※トロッコ問題や臓器くじのような、正解がなく倫理観や論理的思考が問われる「思考実験」をお題にしてください。\n";
        } else if (hint === "トレンド") {
          prompt += "※最新の時事問題、テクノロジーの進化、最近のSNSでの流行、新しいライフスタイル、Z世代の価値観など、現在進行形で話題になっている「トレンド」に関するお題にしてください。政治、経済、文化、エンタメなど、様々なジャンルから最新のトピックを選んでください。\n";
        } else if (hint === "エンタメ") {
          prompt += "※「エンタメ業界」そのものについての議論ではなく、映画、アニメ、漫画、ゲーム、音楽などの「エンタメ作品のテーマや設定」を題材にしたお題にしてください。（例：「もし魔法が使えたら」「ゾンビパニックが起きたら」「タイムリープできるなら」など、フィクションの世界観を現実の議論に持ち込むようなテーマ）\n";
        }
      } else {
        prompt += "トレンドや日常の話題、哲学的なもの、くだらないものなど、AI関連以外の多様なジャンルからランダムに選んでください。";
      }
      prompt += "\n出力はお題のテキストのみにしてください。";

      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          temperature: 1.0,
          safetySettings: [
            { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
            { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE }
          ]
        }
      });
      const suggested = response.text?.trim() || "";
      if (suggested) {
        setState(prev => ({ ...prev, topic: suggested }));
        // お題に合わせてユーザーの役割も自動生成
        suggestUserRole(suggested);
      }
    } catch (e) {
      console.error(e);
      alert(describeAIError(e, "お題の提案に失敗しました。"));
    } finally {
      setIsSuggestingTopic(false);
    }
  };

  const generateMidSummary = async () => {
    if (isSummarizing) return;
    setIsSummarizing(true);
    try {
      const ai = await getAI();
      if (!ai) return;
      const model = DEFAULT_MODEL; // Standard fast model for summary
      
      const historyText = stateRef.current.messages.map(msg => `${msg.participantName}: ${msg.content}`).join('\n');
      const participantsText = state.participants.map(p => `${p.name} (${p.role}) - 性格: ${p.personality}${p.hiddenPrompt ? ` / 裏設定: ${p.hiddenPrompt}` : ''}`).join('\n');

      const prompt = `
        以下の議論の「ここまでのまとめ」を作成してください。
        
        テーマ: ${state.topic}
        参加者: ${participantsText}
        
        議論の内容:
        ${historyText}
        
        以下のMarkdown形式で出力してください：
        
        ### 📌 ここまでの議論の要点
        （これまでの議論でどのような意見が出たか、どのような流れになっているかを150文字程度でわかりやすくまとめる）
        
        ### ⚡ 現在の対立点や注目ポイント
        （参加者間で意見が分かれている点や、今後深掘りすべきポイントを箇条書きで2〜3点挙げる）
        
        重要：
        - 簡潔にわかりやすくまとめてください。
        - 箇条書きなどを活用して読みやすくしてください。
        - 議論のテーマが鋭い思考実験や極論であっても、議論の内容を忠実に要約してください。
      `;

      const response = await ai.models.generateContent({
        model,
        contents: [{ parts: [{ text: prompt }] }],
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          safetySettings: [
            { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
            { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE }
          ]
        }
      });

      const summary = response.text || "要約の生成に失敗しました。";
      
      const systemMessage: Message = {
        id: Date.now().toString(),
        participantId: 'system',
        participantName: 'AIまとめ',
        content: summary,
        timestamp: Date.now(),
      };

      setState(prev => {
        const nextState = {
          ...prev,
          messages: [...prev.messages, systemMessage]
        };
        stateRef.current = nextState;
        return nextState;
      });
    } catch (error) {
      console.error("Mid Summary Error:", error);
      setState(prev => ({ ...prev, error: describeAIError(error, "まとめの生成に失敗しました。") }));
    } finally {
      setIsSummarizing(false);
    }
  };

  const generateSummary = async () => {
    if (isSummarizing) return;
    setIsSummarizing(true);
    try {
      const ai = await getAI();
      if (!ai) return;
      const model = DEFAULT_MODEL; // Standard fast model for summary
      
      const historyText = stateRef.current.messages.map(msg => `${msg.participantName}: ${msg.content}`).join('\n');
      const participantsText = state.participants.map(p => `${p.name} (${p.role}) - 性格: ${p.personality}${p.hiddenPrompt ? ` / 裏設定: ${p.hiddenPrompt}` : ''}`).join('\n');

      const prompt = `
        以下の議論の最終的なまとめを作成してください。
        
        テーマ: ${state.topic}
        参加者: ${participantsText}
        
        議論の内容:
        ${historyText}
        
        以下のMarkdown形式で出力してください：
        
        ### 📝 議論の結論と要約
        （議論全体を通してどのような結論に至ったか、あるいはどのような対立軸が残ったかを200〜300文字程度でわかりやすくまとめる）
        
        ### 💡 各参加者の最終的なスタンスと感想
        （各参加者の名前を見出しにし、キャラクターの性格や口調を完全に再現した一人称の感想を箇条書きで記載する。各100文字程度。一人称や口癖は原作通りに完璧に再現すること）
        
        ### 🎯 今後の展望・残された課題
        （この議論を踏まえて、次に考えるべきことや未解決のポイントを箇条書きで2〜3点挙げる）
        
        重要：
        - 議論のテーマが鋭い思考実験や極論であっても、議論の内容を忠実に要約し、キャラクターの感想もそのスタンスを維持して出力してください。
        - キャラクターの口調や性格を維持してください。
        - 簡潔にまとめてください。
      `;

      const response = await ai.models.generateContent({
        model,
        contents: [{ parts: [{ text: prompt }] }],
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          safetySettings: [
            { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
            { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE }
          ]
        }
      });

      const summary = response.text || "要約の生成に失敗しました。";
      
      const systemMessage: Message = {
        id: Date.now().toString(),
        participantId: 'system',
        participantName: 'AIまとめ',
        content: summary,
        timestamp: Date.now(),
      };

      setState(prev => {
        const nextMessages = [...prev.messages, systemMessage];
        const nextHistory = prev.history.map(h => 
          h.id === prev.sessionId ? { ...h, messages: nextMessages, summary } : h
        );
        const nextState = { ...prev, messages: nextMessages, summary, history: nextHistory };
        stateRef.current = nextState;
        return nextState;
      });
    } catch (error) {
      console.error("Summary Error:", error);
      setState(prev => ({ ...prev, error: describeAIError(error, "まとめの生成に失敗しました。") }));
    } finally {
      setIsSummarizing(false);
    }
  };

  const runDebateLoop = async (extension = 0) => {
    const currentLoopId = ++loopIdRef.current;
    try {
      if (!debateLoopRef.current) return;

      const { currentTurnIndex, participants, messages, turnDelay } = stateRef.current;
      const maxTurns = stateRef.current.maxTurns + extension;
      
      if (currentTurnIndex >= maxTurns) {
        debateLoopRef.current = false;
        setState(prev => {
          const nextState = { ...prev, isFinished: true, isDebating: false };
          stateRef.current = nextState;
          return nextState;
        });
        return;
      }

      const lastMessage = messages[messages.length - 1];
      const lastSpeakerId = lastMessage?.participantId;
      
      const turnsLeft = maxTurns - currentTurnIndex;
      const moderators = participants.filter(p => p.isModerator);
      
      // Calculate last spoken index for each participant
      const lastSpokenIndex = new Map<string, number>();
      participants.forEach(p => lastSpokenIndex.set(p.id, -1));
      messages.forEach((m, idx) => {
        lastSpokenIndex.set(m.participantId, idx);
      });

      const unspokenParticipants = participants.filter(p => lastSpokenIndex.get(p.id) === -1);
      
      let currentParticipant: Participant;

      const addressed = nextAddressedParticipant(messages, participants);
      if (addressed) {
        currentParticipant = addressed;
      } else if ((turnsLeft === 1 || (IS_DEMO && messages.length === 0)) && moderators.length > 0) {
        currentParticipant = moderators[0];
      } else if (unspokenParticipants.length > 0 && turnsLeft <= unspokenParticipants.length + (moderators.length > 0 ? 1 : 0)) {
        const unspokenNonModerators = unspokenParticipants.filter(p => !p.isModerator);
        if (unspokenNonModerators.length > 0) {
          currentParticipant = unspokenNonModerators[0];
        } else {
          currentParticipant = unspokenParticipants[0];
        }
      } else {
        // Score-based selection for balanced turns and handling mentions
        let bestScore = -Infinity;
        let candidates: Participant[] = [];

        // Check if the conversation is looping between 2 participants
        const recentSpeakersList = messages.slice(-4).map(m => m.participantId);
        const isLooping = recentSpeakersList.length >= 4 && new Set(recentSpeakersList).size === 2;
        const loopingParticipants = new Set(recentSpeakersList);

        participants.forEach(p => {
          if (p.id === lastSpeakerId) return; // Don't speak twice in a row

          let score = 0;
          const lastSpoken = lastSpokenIndex.get(p.id)!;
          
          // Factor 1: Balance (time since last spoke)
          // Make it exponential so that if someone hasn't spoken for a while, they are guaranteed to speak soon.
          const messagesSinceSpoken = lastSpoken === -1 ? messages.length + 10 : (messages.length - lastSpoken);
          score += Math.pow(messagesSinceSpoken, 2) * 100;

          // Factor 2: Break loops
          if (isLooping && !loopingParticipants.has(p.id) && participants.length > 2) {
            score += 20000; // 絶大なボーナスを与えてループを断ち切る
          }

          // Factor 3: Pending mentions
          // Find the most recent message mentioning this participant AFTER their last spoken message
          let mostRecentMentionIdx = -1;
          
          for (let i = messages.length - 1; i > lastSpoken; i--) {
            const content = messages[i].content;
            if (mentionsParticipant(content, p)) {
              mostRecentMentionIdx = i;
              break;
            }
          }

          if (mostRecentMentionIdx !== -1) {
            const messagesSinceMention = messages.length - mostRecentMentionIdx;
            // メンションボーナスを与える（呼ばれたら最優先で答える）
            let mentionBonus = 5000;
            
            // メンションされたのが少し前ならボーナスを減らす（話題が流れた可能性があるため）
            if (messagesSinceMention > 2) {
               mentionBonus = 1000;
            }
            
            // ループ打破ボーナスが効いている場合はメンションボーナスを無効化または弱める
            if (isLooping && !loopingParticipants.has(p.id)) {
              // ループ打破対象者へのメンションならさらにボーナス
              mentionBonus += 5000;
            } else if (isLooping && loopingParticipants.has(p.id)) {
              // ループしている当事者同士のメンションはボーナスを減らす
              mentionBonus = 0;
            }

            score += mentionBonus - (messagesSinceMention * 10);
          }

          if (score > bestScore) {
            bestScore = score;
            candidates = [p];
          } else if (score === bestScore) {
            candidates.push(p);
          }
        });

        if (candidates.length > 0) {
          currentParticipant = candidates[Math.floor(Math.random() * candidates.length)];
        } else {
          currentParticipant = participants.find(p => p.id !== lastSpeakerId) || participants[0];
        }
      }
      
      // The extension starts its own loop, so leave isDebating untouched until it succeeds.
      if (!extension) setState(prev => {
        if (prev.isDebating) return prev;
        const nextState = { ...prev, isDebating: true };
        stateRef.current = nextState;
        return nextState;
      });

      setGeneratingSpeakerId(currentParticipant.id);
      const response = await generateResponse(currentParticipant, messages, turnsLeft);
      
      if (!debateLoopRef.current || loopIdRef.current !== currentLoopId) return;

      if (!response) {
        stopDebate();
        return;
      }
      const { content, mode, aiLabel } = response;
      const extended = extension ? { maxTurns, isFinished: false, summary: undefined } : {};

      const newMessage: Message = {
        id: Date.now().toString(),
        participantId: currentParticipant.id,
        participantName: currentParticipant.name,
        content,
        mode,
        ...(aiLabel ? { aiLabel } : {}),
        timestamp: Date.now(),
      };

      // The answer to a human intervention is shown right away, even when stepping by hand.
      if (stateRef.current.isManualProgression && messages.length > 0 && lastSpeakerId !== 'user') {
        setState(s => {
          const nextHistory = s.history.map(h => 
            h.id === s.sessionId 
              ? { ...h, ...extended, pendingMessage: newMessage }
              : h
          );
          const nextState = { ...s, ...extended, pendingMessage: newMessage, isDebating: false, isWaitingForUserAction: false, history: nextHistory };
          stateRef.current = nextState;
          return nextState;
        });
        debateLoopRef.current = false;
        return;
      }

      const nextTurnIndex = stateRef.current.currentTurnIndex + 1;
      const isFinished = nextTurnIndex >= maxTurns;

      setState(s => {
        const nextMessages = [...s.messages, newMessage];
        const actualNextTurnIndex = s.currentTurnIndex + 1;
        const actualIsFinished = actualNextTurnIndex >= maxTurns;
        const nextHistory = s.history.map(h => 
          h.id === s.sessionId 
            ? { ...h, ...extended, messages: nextMessages, currentTurnIndex: actualNextTurnIndex, isFinished: actualIsFinished }
            : h
        );
        const nextState = {
          ...s,
          ...extended,
          messages: nextMessages,
          currentTurnIndex: actualNextTurnIndex,
          history: nextHistory,
          isDebating: false, // Turn off thinking indicator during delay
          isWaitingForUserAction: false,
          ...(actualIsFinished ? { isFinished: true } : {})
        };
        stateRef.current = nextState;
        return nextState;
      });

      if (isFinished) {
        debateLoopRef.current = false;
        return;
      }

      if (stateRef.current.isManualProgression) {
        if (debateLoopRef.current && !stateRef.current.isFinished && loopIdRef.current === currentLoopId) {
          // Use a small delay to ensure stateRef.current is updated
          setTimeout(() => {
            if (debateLoopRef.current && !stateRef.current.isFinished && loopIdRef.current === currentLoopId) {
              setState(s => {
                if (s.isDebating) return s;
                const nextState = { ...s, isDebating: true };
                stateRef.current = nextState;
                return nextState;
              });
            }
          }, 100);
        }
      } else {
        // Wait for the pause, then until the remark just made is on the monitor: the next
        // speaker thinks while this one is read, and at most one remark waits in line.
        const goOn = () => {
          if (!(debateLoopRef.current && !stateRef.current.isFinished && loopIdRef.current === currentLoopId)) return;
          if (onAirShownRef && onAirShownRef.current < stateRef.current.messages.length) {
            setTimeout(goOn, 200);
            return;
          }
          {
            setState(s => {
              if (s.isDebating) return s;
              const nextState = { ...s, isDebating: true };
              stateRef.current = nextState;
              return nextState;
            });
          }
        };
        setTimeout(goOn, turnDelay);
      }

    } catch (error: any) {
      if (!debateLoopRef.current || loopIdRef.current !== currentLoopId) return;
      console.error("Debate loop error:", error);
      stopDebate();
      const errMsg = String(error?.message || error);
      let friendlyMessage = "AIの応答生成中にエラーが発生しました。APIキーやネットワーク接続を確認してください。";
      if (IS_DEMO) {
        friendlyMessage = "固定応答を表示できませんでした。";
      } else if (error instanceof AIUnavailableError) {
        friendlyMessage = error.message;
      } else if (errMsg.includes('permission denied') || errMsg.includes('PERMISSION_DENIED') || errMsg.includes('403')) {
        friendlyMessage = "Gemini APIのアクセス権限エラー（Permission Denied）が発生しました。APIキーの権限が無効か、選択中のプロジェクトでAPIが未有効化されている可能性があります。設定（⚙️）から別のAPIキーを設定・選択してください。";
      } else if (errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.includes('depleted') || errMsg.includes('429')) {
        friendlyMessage = "API利用上限（RESOURCE_EXHAUSTED）または無料クレジット残高不足が発生しました。設定（⚙️）から有効なAPIキーを設定・選択してください。";
      } else if (errMsg) {
        // Name the failure so a report from the screen says where it broke.
        friendlyMessage += `（詳細：${errMsg.slice(0, 80)}）`;
      }
      setState(prev => ({ 
        ...prev, 
        error: friendlyMessage
      }));
    } finally {
      if (loopIdRef.current === currentLoopId) setGeneratingSpeakerId(null);
    }
  };

  const startDebate = () => {
    if (!state.topic.trim()) {
      alert("議論のテーマを入力してください。");
      return;
    }
    if (state.participants.length < 2) {
      alert("議論を開始するには、参加者が2人以上必要です。");
      return;
    }
    if (stateRef.current.isDebating) return;

    setIsSettingUp(false);
    
    setState(prev => {
      const isAlreadyInHistory = prev.history.some(h => h.id === prev.sessionId);
      let newHistory = prev.history;
      
      if (!isAlreadyInHistory) {
        const newSession: DebateSession = {
          id: prev.sessionId,
          topic: prev.topic,
          participants: prev.participants,
          messages: prev.messages,
          timestamp: Date.now(),
          currentTurnIndex: prev.currentTurnIndex,
          maxTurns: prev.maxTurns,
          model: prev.model,
          summary: prev.summary
        };
        newHistory = [newSession, ...prev.history];
      }
      
      const nextState = { ...prev, isDebating: true, isWaitingForUserAction: false, history: newHistory };
      stateRef.current = nextState;
      return nextState;
    });
    
    debateLoopRef.current = true;
  };

  const stopDebate = () => {
    setGeneratingSpeakerId(null);
    loopIdRef.current++;
    setState(prev => {
      if (!prev.isDebating) return prev;
      const nextState = { ...prev, isDebating: false };
      stateRef.current = nextState;
      return nextState;
    });
    debateLoopRef.current = false;
  };

  const revealNextMessage = () => {
    setState(s => {
      if (!s.pendingMessage) return s;
      if (s.isDebating) return s;
      
      const nextMessages = [...s.messages, s.pendingMessage];
      const nextTurnIndex = s.currentTurnIndex + 1;
      const isFinished = nextTurnIndex >= s.maxTurns;
      const nextHistory = s.history.map(h => 
        h.id === s.sessionId 
          ? { ...h, messages: nextMessages, currentTurnIndex: nextTurnIndex, pendingMessage: null, isFinished }
          : h
      );
      const nextState = {
        ...s,
        messages: nextMessages,
        currentTurnIndex: nextTurnIndex,
        history: nextHistory,
        pendingMessage: null,
        isDebating: false,
        isWaitingForUserAction: false,
        ...(isFinished ? { isFinished: true } : {})
      };
      stateRef.current = nextState;
      if (!isFinished) {
        debateLoopRef.current = true;
        // Use a small delay to ensure stateRef.current is updated
        setTimeout(() => {
          if (debateLoopRef.current && !stateRef.current.isFinished) {
            setState(s => {
              if (s.isDebating) return s;
              const nextState = { ...s, isDebating: true };
              stateRef.current = nextState;
              return nextState;
            });
          }
        }, 100);
      }
      return nextState;
    });
  };

  const resumeDebate = () => {
    setState(prev => {
      if (prev.pendingMessage) {
        const nextMessages = [...prev.messages, prev.pendingMessage];
        const nextTurnIndex = prev.currentTurnIndex + 1;
        const isFinished = nextTurnIndex >= prev.maxTurns;
        const nextHistory = prev.history.map(h => 
          h.id === prev.sessionId 
            ? { ...h, messages: nextMessages, currentTurnIndex: nextTurnIndex, pendingMessage: null, isFinished }
            : h
        );
        const nextState = {
          ...prev,
          messages: nextMessages,
          currentTurnIndex: nextTurnIndex,
          history: nextHistory,
          pendingMessage: null,
          isDebating: !isFinished,
          isWaitingForUserAction: false,
          ...(isFinished ? { isFinished: true } : {})
        };
        stateRef.current = nextState;
        if (!isFinished) debateLoopRef.current = true;
        return nextState;
      }

      if (prev.isDebating && !prev.isWaitingForUserAction) {
        debateLoopRef.current = true;
        return prev;
      }

      debateLoopRef.current = true;
      const nextState = { ...prev, isDebating: true, isWaitingForUserAction: false };
      stateRef.current = nextState;
      return nextState;
    });
  };

  const continueDebate = (turns: number) => {
    if (debateLoopRef.current) return;
    debateLoopRef.current = true;
    // Keep the finished debate intact until the first extension reply arrives.
    void runDebateLoop(turns);
  };

  const startNewDebate = () => {
    if (hasUnsavedDebateSetup(state, DEFAULT_TOPICS, DEFAULT_PARTICIPANTS) &&
        !window.confirm('議題や参加者の未保存の変更を破棄して、新しい議論を開始しますか？')) return;
    stopDebate();
    setState(prev => ({
      ...prev,
      sessionId: `s-${Date.now()}`,
      topic: DEFAULT_TOPICS[Math.floor(Math.random() * DEFAULT_TOPICS.length)],
      participants: DEFAULT_PARTICIPANTS,
      messages: [],
      currentTurnIndex: 0,
      isDebating: false,
      isFinished: false,
      summary: undefined,
      pendingMessage: null
    }));
    setIsSettingUp(true);
  };

  const cloneDebate = () => {
    stopDebate();
    
    setState(prev => ({
      ...prev,
      sessionId: `s-${Date.now()}`,
      topic: "",
      messages: [],
      currentTurnIndex: 0,
      isDebating: false,
      isWaitingForUserAction: false,
      isFinished: false,
      summary: undefined,
      pendingMessage: null
    }));
    setIsSettingUp(true);
  };

  const loadSession = (session: DebateSession) => {
    stopDebate();
    setState(prev => ({
      ...prev,
      sessionId: session.id,
      topic: session.topic,
      participants: session.participants,
      messages: session.messages,
      currentTurnIndex: session.currentTurnIndex,
      model: session.model || DEFAULT_MODEL,
      summary: session.summary,
      maxTurns: session.maxTurns ?? prev.maxTurns,
      isFinished: session.currentTurnIndex >= (session.maxTurns ?? prev.maxTurns),
      isDebating: false,
      pendingMessage: session.pendingMessage || null
    }));
    setIsSettingUp(false);
  };

  const deleteSession = (id: string) => {
    if (!window.confirm('この議論を履歴から削除しますか？')) return;
    setState(prev => ({
      ...prev,
      history: prev.history.filter(s => s.id !== id)
    }));
  };

  const saveToHistory = () => {
    setState(prev => {
      if (!prev.topic.trim()) return prev;
      
      const currentSession: DebateSession = {
        id: prev.sessionId,
        topic: prev.topic,
        participants: prev.participants,
        messages: prev.messages,
        timestamp: Date.now(),
        summary: prev.summary,
        currentTurnIndex: prev.currentTurnIndex,
        maxTurns: prev.maxTurns,
        model: prev.model,
        pendingMessage: prev.pendingMessage
      };
      
      const existingIndex = prev.history.findIndex(h => h.id === prev.sessionId);
      let newHistory = [...prev.history];
      
      if (existingIndex >= 0) {
        newHistory[existingIndex] = currentSession;
      } else {
        newHistory = [currentSession, ...newHistory];
      }
      
      return { ...prev, history: newHistory };
    });
  };

  const copySettingsFromSession = (session: DebateSession) => {
    stopDebate();
    setState(prev => ({
      ...prev,
      sessionId: `s-${Date.now()}`,
      topic: session.topic,
      participants: session.participants,
      messages: [],
      currentTurnIndex: 0,
      isDebating: false,
      isWaitingForUserAction: false,
      isFinished: false,
      summary: undefined,
      pendingMessage: null
    }));
    setIsSettingUp(true);
  };

  return {
    isSuggestingTopic, isSuggestingUserRole, isSummarizing,
    generatingSpeakerId, debateLoopRef,
    suggestTopic, suggestUserRole, generateSummary, generateMidSummary,
    startDebate, stopDebate, resumeDebate, continueDebate, revealNextMessage,
    startNewDebate, cloneDebate,
    loadSession, deleteSession, saveToHistory, copySettingsFromSession,
  };
};
