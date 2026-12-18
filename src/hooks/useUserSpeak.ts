import React, { useState } from 'react';
import { HarmCategory, HarmBlockThreshold, ThinkingLevel } from '@google/genai';
import { DEFAULT_MODEL } from '../constants';
import { mentionsParticipant } from '../debateRules';
import type { AIClient } from './useApiKey';
import { describeAIError } from '../ai/errors';
import { DebateState, Message } from '../types';

interface UseUserSpeakProps {
  state: DebateState;
  setState: React.Dispatch<React.SetStateAction<DebateState>>;
  stopDebate: () => void;
  resumeDebate: () => void;
  stateRef: React.MutableRefObject<DebateState>;
  getAI: () => Promise<AIClient | null>;
}

export const useUserSpeak = ({
  state, setState, stopDebate, resumeDebate, stateRef, getAI
}: UseUserSpeakProps) => {
  const [userMessage, setUserMessage] = useState('');
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [isUserResponding, setIsUserResponding] = useState(false);
  const [isGeneratingIdea, setIsGeneratingIdea] = useState(false);

  const generateInterventionIdea = async () => {
    setIsGeneratingIdea(true);
    try {
      const ai = await getAI();
      if (!ai) return;
      const model = state.model || DEFAULT_MODEL;
      
      const participantsText = state.participants.map(p => `${p.name} (${p.role})`).join('、');
      
      // 直近のメッセージ（最大10件）を取得
      const recentMessages = state.messages
        .filter(m => m.participantId !== 'system')
        .slice(-10)
        .map(msg => `${msg.participantName}: ${msg.content}`)
        .join('\n');
        
      // 最新のまとめを取得
      const systemMessages = state.messages.filter(m => m.participantId === 'system');
      const latestSummary = systemMessages.length > 0 ? systemMessages[systemMessages.length - 1].content : null;

      const prompt = `
        あなたはディベートのファシリテーターです。
        以下の議論の流れを踏まえて、ユーザーが議論に介入するための鋭い意見や質問のアイデアを1つ提案してください。
        
        テーマ: ${state.topic}
        参加者: ${participantsText}
        
        ${latestSummary ? `ここまでのまとめ:\n${latestSummary}\n` : ''}
        
        直近の議論:
        ${recentMessages}
        
        重要:
        - そのままチャットの入力欄に入れられる形式（一人称のセリフ）で出力してください。
        - 議論のテーマが鋭い思考実験や極論であっても、テーマに沿った鋭い意見を提案してください。
        - 議論をさらに深める、あるいは新しい視点を提供するような内容にしてください。
        - 50文字〜100文字程度で簡潔にまとめてください。
        - 出力は提案する発言内容のテキストのみにしてください（「〜はいかがでしょうか」などの前置きは不要です）。
      `;

      const response = await ai.models.generateContent({
        model,
        contents: [{ parts: [{ text: prompt }] }],
        config: {
          safetySettings: [
            { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
            { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE }
          ]
        }
      });

      const idea = response.text?.trim() || "";
      if (idea) {
        setUserMessage(idea);
        setIsInputFocused(true);
        stopDebate();
      }
    } catch (error: any) {
      console.error("Generate idea error:", error);
      alert(describeAIError(error, "アイデアの生成に失敗しました。APIキーやネットワーク接続を確認してください。"));
    } finally {
      setIsGeneratingIdea(false);
    }
  };

  const handleUserSpeak = async () => {
    if (!userMessage.trim()) return;

    stopDebate();
    
    setIsUserResponding(true);

    try {
      const userMsg: Message = {
        id: Date.now().toString(),
        participantId: 'user',
        participantName: state.userRole || 'ユーザー',
        content: userMessage,
        timestamp: Date.now(),
      };

      // Add user message first
      setState(prev => {
        const nextMessages = [...prev.messages, userMsg];
        const nextTurnIndex = prev.currentTurnIndex + 1;
        
        // もし議論が終了していた場合（または終了間際の場合）、AIが返答できるようにmaxTurnsを増やす
        let nextMaxTurns = prev.maxTurns;
        let nextIsFinished = prev.isFinished;
        const nextSummary = prev.summary;
        
        if (nextTurnIndex >= prev.maxTurns) {
          // Check how many participants are mentioned in the user message
          const mentionedCount = prev.participants.filter(person => mentionsParticipant(userMessage, person)).length;

          // If no one is mentioned, 1 person answers. If N people are mentioned, N people answer.
          const turnsToAdd = Math.max(1, mentionedCount);
          nextMaxTurns = nextTurnIndex + turnsToAdd; // ユーザーのターン + AIの返答ターン
          nextIsFinished = false; // 議論を再開
          // まとめはクリアせず、そのまま残す（まとめの下から続けるため）
        }

        const nextHistory = prev.history.map(h => 
          h.id === prev.sessionId ? { 
            ...h, 
            messages: nextMessages, 
            currentTurnIndex: nextTurnIndex,
            maxTurns: nextMaxTurns,
            pendingMessage: null,
            isFinished: nextIsFinished,
            summary: nextSummary
          } : h
        );
        const nextState = {
          ...prev,
          messages: nextMessages,
          currentTurnIndex: nextTurnIndex,
          maxTurns: nextMaxTurns,
          isFinished: nextIsFinished,
          pendingMessage: null,
          summary: nextSummary,
          isWaitingForUserAction: false,
          history: nextHistory
        };
        stateRef.current = nextState;
        return nextState;
      });
      setUserMessage('');

      setIsUserResponding(false);
      // 介入後、自動的に議論を再開する
      resumeDebate();
    } catch (error) {
      console.error("User speak error:", error);
      setIsUserResponding(false);
      setState(prev => ({ 
        ...prev, 
        isWaitingForUserAction: true,
        error: "エラーが発生しました。"
      }));
    }
  };

  return {
    userMessage, setUserMessage,
    isInputFocused, setIsInputFocused,
    isUserResponding,
    isGeneratingIdea,
    handleUserSpeak,
    generateInterventionIdea,
  };
};
