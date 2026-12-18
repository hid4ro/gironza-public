import React, { useState } from 'react';
import { setStored } from '../storage';
import { Type, HarmCategory, HarmBlockThreshold, ThinkingLevel } from '@google/genai';
import { Participant, DebateState } from '../types';
import { COLORS, DEFAULT_MODEL } from '../constants';
import { IS_DEMO } from '../mode';
import type { AIClient } from './useApiKey';
import { requestServerConsent } from '../ai/consent';
import { readParticipantDraft, readParticipantDrafts, readParticipantUpdates } from '../ai/participantShape';
import { AIUnavailableError, describeAIError, SUGGESTION_FAILURE_MESSAGE } from '../ai/errors';

interface UseParticipantsProps {
  state: DebateState;
  setState: React.Dispatch<React.SetStateAction<DebateState>>;
  getAI: () => Promise<AIClient | null>;
  savedParticipants: Participant[];
  setSavedParticipants: React.Dispatch<React.SetStateAction<Participant[]>>;
  setShowSavedParticipants: React.Dispatch<React.SetStateAction<boolean>>;
}

export const useParticipants = ({
  state, setState, getAI,
  savedParticipants, setSavedParticipants, setShowSavedParticipants
}: UseParticipantsProps) => {
  const [isInferring, setIsInferring] = useState<Record<string, boolean>>({});
  const [isSuggestingOne, setIsSuggestingOne] = useState(false);
  const [isSuggestingFour, setIsSuggestingFour] = useState(false);
  const [isGeneratingAvatar, setIsGeneratingAvatar] = useState<Record<string, boolean>>({});

  const resizeImage = (dataUrl: string, maxWidth = 256, maxHeight = 256): Promise<string> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        
        if (width > height) {
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
        } else {
          if (height > maxHeight) {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }
        
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.8));
        } else {
          resolve(dataUrl);
        }
      };
      img.onerror = () => reject(new Error("Invalid avatar image"));
      img.src = dataUrl;
    });
  };

  const generateAvatar = async (participant: Participant) => {
    const { id, name, role, personality } = participant;
    if (!name && !role) return;
    setIsGeneratingAvatar(prev => ({ ...prev, [id]: true }));
    const generateWithRetry = async (ai: AIClient, retryCount = 0): Promise<void> => {
      // 1. Wikipedia APIからの取得を試みる (有名人や歴史上の人物対策)
      if (!IS_DEMO && retryCount === 0 && name) {
        try {
          const wikiUrl = `https://ja.wikipedia.org/w/api.php?action=query&prop=pageimages&titles=${encodeURIComponent(name)}&format=json&pithumbsize=400&origin=*`;
          const wikiRes = await fetch(wikiUrl);
          const wikiData = await wikiRes.json();
          const pages = wikiData?.query?.pages;
          if (pages) {
            const pageId = Object.keys(pages)[0];
            const thumbnailUrl = pages[pageId]?.thumbnail?.source;
            if (pageId !== "-1" && thumbnailUrl) {
              // Fetch the image to process it through resizeImage (avoids direct hotlinking issues and ensures uniform size)
              const imgRes = await fetch(thumbnailUrl);
              const blob = await imgRes.blob();
              const reader = new FileReader();
              const dataUrl = await new Promise<string>((resolve) => {
                reader.onloadend = () => resolve(reader.result as string);
                reader.readAsDataURL(blob);
              });
              const resizedUrl = await resizeImage(dataUrl);
              updateParticipant(id, { avatarUrl: resizedUrl });
              return;
            }
          }
        } catch (wikiError) {
          console.warn("Wikipedia API image fetch failed:", wikiError);
        }
      }

      // 2. Wikipediaで見つからなければAIで画像生成を試みる
      try {
        const prompt = `A high-quality, professional close-up face portrait of a fictional person. 
          NO TEXT, NO LETTERS, NO TYPOGRAPHY. 
          Name: ${name || 'Unknown'}
          Role: ${role || 'Participant'}
          Personality: ${personality || 'Neutral'}
          Style: Clean digital illustration, minimalist background, centered face-only portrait.`;
        
        const response = await ai.models.generateContent({
          model: 'gemini-3.1-flash-lite-image',
          contents: {
            parts: [
              {
                text: prompt,
              },
            ],
          },
        });

        if (response.promptFeedback?.blockReason) {
          throw new Error(`Prompt blocked: ${response.promptFeedback.blockReason}`);
        }

        if (response.candidates?.[0]?.finishReason && response.candidates[0].finishReason !== 'STOP') {
          throw new Error(`Generation stopped with reason: ${response.candidates[0].finishReason}`);
        }

        if (response.candidates?.[0]?.content?.parts) {
          let textResponse = "";
          for (const part of response.candidates[0].content.parts) {
            if (part.inlineData) {
              const imageUrl = `data:${part.inlineData.mimeType || 'image/png'};base64,${part.inlineData.data}`;
              const resizedUrl = await resizeImage(imageUrl);
              updateParticipant(id, { avatarUrl: resizedUrl });
              return;
            }
            if (part.text) {
              textResponse += part.text;
            }
          }
          if (textResponse) {
            console.warn("Model returned text instead of image:", textResponse);
            throw new Error(`Image generation refused: ${textResponse}`);
          }
        }
        
        console.error("Avatar generation response:", JSON.stringify(response, null, 2));
        throw new Error(`No image data found. Response: ${JSON.stringify(response)}`);
      } catch (error) {
        if (retryCount < 1 && !(error instanceof AIUnavailableError)) {
          console.log(`Avatar generation failed, retrying... (${retryCount + 1})`);
          await new Promise(resolve => setTimeout(resolve, 1000));
          return generateWithRetry(ai, retryCount + 1);
        }
        throw error;
      }
    };

    try {
      const ai = await getAI();
      if (!ai || (!IS_DEMO && !(await requestServerConsent()))) return;
      await generateWithRetry(ai);
    } catch (error) {
      updateParticipant(id, { avatarUrl: undefined });
      if (error instanceof AIUnavailableError && error.reason === 'image-unsupported') return;
      setState(prev => ({ ...prev, error: '画像を取得できなかったため、文字のアバターを表示します。' }));
    } finally {
      setIsGeneratingAvatar(prev => ({ ...prev, [id]: false }));
    }
  };

  const handleAvatarUpload = (id: string, file: File) => {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onloadend = async () => {
      try {
        if (typeof reader.result !== 'string') throw new Error("Unreadable avatar image");
        const resizedUrl = await resizeImage(reader.result);
        updateParticipant(id, { avatarUrl: resizedUrl });
      } catch {
        setState(prev => ({ ...prev, error: '画像を読み込めませんでした。' }));
      }
    };
    reader.readAsDataURL(file);
  };

  const saveParticipant = async (p: Participant) => {
    const newSaved = [...savedParticipants.filter(sp => sp.id !== p.id), p];
    setSavedParticipants(newSaved);
    await setStored('saved_participants', newSaved);
    alert(`${p.name || '参加者'}を保存しました。`);
  };

  const deleteSavedParticipant = async (id: string) => {
    const newSaved = savedParticipants.filter(sp => sp.id !== id);
    setSavedParticipants(newSaved);
    await setStored('saved_participants', newSaved);
  };

  const addSavedParticipant = (p: Participant) => {
    const newId = `p-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const newParticipant = { ...p, id: newId };
    setState(prev => ({
      ...prev,
      participants: [...prev.participants, newParticipant]
    }));
    setShowSavedParticipants(false);
  };

  const addParticipant = () => {
    const newId = `p-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const newParticipant: Participant = {
      id: newId,
      name: '',
      role: '',
      personality: '',
      color: COLORS[state.participants.length % COLORS.length]
    };
    setState(prev => ({
      ...prev,
      participants: [newParticipant, ...prev.participants]
    }));
  };

  const removeParticipant = (id: string) => {
    if (state.participants.length <= 2) return;
    setState(prev => ({
      ...prev,
      participants: prev.participants.filter(p => p.id !== id)
    }));
  };

  const updateParticipant = (id: string, updates: Partial<Participant>) => {
    setState(prev => {
      let newParticipants = prev.participants.map(p => p.id === id ? { ...p, ...updates } : p);
      
      // Enforce max 1 moderator
      if (updates.isModerator === true) {
        newParticipants = newParticipants.map(p => 
          p.id === id ? p : { ...p, isModerator: false }
        );
      }
      
      return {
        ...prev,
        participants: newParticipants
      };
    });
  };

  const generateFourParticipants = async (hint: string) => {
    if (isSuggestingFour) return;
    setIsSuggestingFour(true);
    try {
      const ai = await getAI();
      if (!ai) return;
      const model = state.model || DEFAULT_MODEL;
      const topic = state.topic || "未設定";

      const prompt = `
        議論のテーマ: ${topic}
        ${hint ? `ユーザーからの要望: ${hint}` : ''}

        上記の「議論のテーマ」と「要望」に基づいて、議論を行うための4人の参加者を生成してください。
        4人はそれぞれ異なる議論上の役割（例：賛成派、反対派、中立派、司会進行、専門家など）を持つようにし、多様な視点から議論が白熱するように設定してください。

        【重要】
        - 参加者は原則として、テーマに関わりの深い実在の歴史上の人物（すでに亡くなっている人）から選んでください。作り話の人物や、いま生きている人物は、要望で指定された場合だけにしてください。
        - 単なる一般的なキャラクターではなく、この「テーマ」に直接関わりがある、あるいは特異なバックグラウンドを持つ人物にしてください。
        - 議論のテーマがエッジの効いたもの（デスゲーム、思考実験、哲学など）であっても、そのテーマに完全に合致する魅力的なキャラクターを提案してください。
        - 原作があるキャラクターや実在の人物を提案する場合は、その原作の知識や価値観を反映した設定にしてください。
        - キャラクターの性格や特徴（personality）は、画面に表示されるため、簡潔で分かりやすい言葉で表現してください（メタな指示や「〜の知識がある」といったシステム的な説明は不要です）。
        - キャラクターの「頭の良さ（知能レベル）」「専門知識やバックグラウンド」「具体的な口調の指示」などは、画面に表示されない裏設定（hiddenPrompt）として詳細に記述してください。
        - 4人のうち1人を司会進行役（isModerator: true）に設定しても構いません（必須ではありません）。
      `;

      const response = await ai.models.generateContent({
        model,
        contents: [{ parts: [{ text: prompt }] }],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING, description: "名前" },
                role: { type: Type.STRING, description: "役割" },
                personality: { type: Type.STRING, description: "性格・特徴（画面表示用、100文字程度）" },
                hiddenPrompt: { type: Type.STRING, description: "裏設定・システムプロンプト（知能レベル、知識、口調などの詳細な指示）" },
                isModerator: { type: Type.BOOLEAN, description: "司会進行役かどうか（最大1人まで）" }
              },
              required: ["name", "role", "personality", "hiddenPrompt"]
            }
          },
          safetySettings: [
            { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
            { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE }
          ]
        }
      });

      const drafts = readParticipantDrafts(JSON.parse(response.text || '[]'));
      if (!drafts) throw new Error('Invalid participant suggestions');

      const newParticipants: Participant[] = drafts.map((draft, index) => ({
        id: `p-${Date.now()}-${index}`,
        ...draft,
        color: COLORS[index % COLORS.length]
      }));

      // Ensure max 1 moderator
      let moderatorCount = 0;
      newParticipants.forEach(p => {
        if (p.isModerator) {
          if (moderatorCount > 0) p.isModerator = false;
          moderatorCount++;
        }
      });

      setState(prev => ({
        ...prev,
        participants: newParticipants
      }));

      // Generate avatars for all 4 participants in parallel
      Promise.all(newParticipants.map(p => generateAvatar(p))).catch(e => console.error("Avatar generation error:", e));
    } catch (error: any) {
      console.error("Generate 4 Participants Error:", error);
      alert(describeAIError(error, "4人の参加者の生成中にエラーが発生しました。"));
    } finally {
      setIsSuggestingFour(false);
    }
  };

  const addAiSuggestedParticipant = async () => {
    if (isSuggestingOne) return;
    setIsSuggestingOne(true);
    try {
      const ai = await getAI();
      if (!ai) return;
      const model = state.model || DEFAULT_MODEL;
      
      const currentParticipants = state.participants.map(p => `${p.name} (${p.role}): ${p.personality}`).join('\n');
      const topic = state.topic || "未設定";

      const prompt = `
        議論のテーマ: ${topic}
        現在の参加者:
        ${currentParticipants || "なし"}

        上記の「議論のテーマ」と「現在の参加者」の設定を深く読み取り、この議論をさらに白熱させるための新しい参加者を1人提案してください。

        【重要】
        - 参加者は原則として、テーマに関わりの深い実在の歴史上の人物（すでに亡くなっている人）から選んでください。作り話の人物や、いま生きている人物は、要望で指定された場合だけにしてください。
        - 単なる一般的なキャラクターではなく、この「テーマ」に直接関わりがある、あるいは特異なバックグラウンドを持つ人物にしてください。
        - 「現在の参加者」の意見や役割と被らず、かつ彼らと激しく対立したり、全く新しい鋭い視点を提供できるような、議論の起爆剤となるキャラクターにしてください。
        - 議論のテーマがエッジの効いたもの（デスゲーム、思考実験、哲学など）であっても、そのテーマに合致する魅力的なキャラクターを提案してください。
        - 原作があるキャラクターや実在の人物を提案する場合は、その原作の知識や価値観を反映した設定にしてください。
        - キャラクターの性格や特徴（personality）は、画面に表示されるため、簡潔で分かりやすい言葉で表現してください（メタな指示や「〜の知識がある」といったシステム的な説明は不要です）。
        - キャラクターの「頭の良さ（知能レベル）」「専門知識やバックグラウンド」「具体的な口調の指示」などは、画面に表示されない裏設定（hiddenPrompt）として詳細に記述してください。
      `;

      const response = await ai.models.generateContent({
        model,
        contents: [{ parts: [{ text: prompt }] }],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING, description: "名前" },
              role: { type: Type.STRING, description: "役割" },
              personality: { type: Type.STRING, description: "性格・特徴（画面表示用、100文字程度）" },
              hiddenPrompt: { type: Type.STRING, description: "裏設定・システムプロンプト（知能レベル、知識、口調などの詳細な指示）" }
            },
            required: ["name", "role", "personality", "hiddenPrompt"]
          },
          safetySettings: [
            { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
            { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE }
          ]
        }
      });

      const draft = readParticipantDraft(JSON.parse(response.text || '{}'));
      if (!draft) throw new Error('Invalid participant suggestion');

      const newParticipant: Participant = {
        id: Date.now().toString(),
        name: draft.name,
        role: draft.role,
        personality: draft.personality,
        hiddenPrompt: draft.hiddenPrompt,
        color: COLORS[state.participants.length % COLORS.length]
      };
      setState(prev => ({
        ...prev,
        participants: [newParticipant, ...prev.participants]
      }));
    } catch (error: any) {
      console.error("Suggestion Error:", error);
      alert(describeAIError(error, "AI参加者の生成中にエラーが発生しました。"));
    } finally {
      setIsSuggestingOne(false);
    }
  };

  const inferParticipantDetails = async (participant: Participant) => {
    const { id, name, role, personality, hiddenPrompt } = participant;
    if (!name.trim() && !role.trim() && !personality.trim() && !(hiddenPrompt && hiddenPrompt.trim())) return;
    setIsInferring(prev => ({ ...prev, [id]: true }));
    
    try {
      const ai = await getAI();
      if (!ai) return;
      const model = state.model || DEFAULT_MODEL;
      
      const prompt = `
        以下の参加者情報のうち、空欄の部分を既存の情報から推測して埋めてください。
        
        現在の情報:
        名前: ${name || '(未入力)'}
        役割: ${role || '(未入力)'}
        性格・特徴: ${personality || '(未入力)'}
        裏設定: ${hiddenPrompt || '(未入力)'}
        
        【極めて重要な指示】
        - 入力済みの情報は必ず全文そのまま保持し、一切変更・削除・省略しないでください。
        - 空欄のフィールドのみを補完してください。
        - 特に「性格・特徴」や「裏設定」がすでに入力されている場合は、既存のテキストの末尾に追記する形で補完してください。既存のテキストを書き換えたり要約したりしないでください。
        - 「役割」だけが入力されている場合、その役割にふさわしい実在の歴史上の人物（すでに亡くなっている人）の「名前」を選んでください。
        - 歴史上の人物、有名人、架空のキャラクター、あるいは具体的な職業名など、入力された情報に最もふさわしい設定を補完してください。
        - 入力された情報がエッジの効いたもの（デスゲーム、思考実験、極論など）であっても、その設定にふさわしい内容で補完してください。
        - 原作があるキャラクターや実在の人物の場合は、その原作の知識、口調、価値観などを性格・特徴に反映してください。
        - キャラクターの性格や特徴（personality）は、画面に表示されるため、簡潔で分かりやすい言葉で表現してください（メタな指示や「〜の知識がある」といったシステム的な説明は不要です）。
        - キャラクターの「頭の良さ（知能レベル）」「専門知識やバックグラウンド」「具体的な口調の指示」などは、画面に表示されない裏設定（hiddenPrompt）として詳細に記述してください。
      `;

      const response = await ai.models.generateContent({
        model,
        contents: [{ parts: [{ text: prompt }] }],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING, description: "名前" },
              role: { type: Type.STRING, description: "役割" },
              personality: { type: Type.STRING, description: "性格・特徴（画面表示用）" },
              hiddenPrompt: { type: Type.STRING, description: "裏設定・システムプロンプト（知能レベル、知識、口調など）" }
            },
            required: ["name", "role", "personality", "hiddenPrompt"]
          },
          safetySettings: [
            { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
            { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
            { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE }
          ]
        }
      });

      const updates = readParticipantUpdates(JSON.parse(response.text || '{}'));
      if (!updates) throw new Error('Invalid participant updates');
      updateParticipant(id, updates);
    } catch (error) {
      const message = error instanceof AIUnavailableError && error.reason === 'quota'
        ? error.message
        : SUGGESTION_FAILURE_MESSAGE;
      setState(prev => ({ ...prev, error: message }));
    } finally {
      setIsInferring(prev => ({ ...prev, [id]: false }));
    }
  };

  return {
    isInferring, isSuggestingOne, isSuggestingFour, isGeneratingAvatar,
    generateAvatar, handleAvatarUpload,
    addParticipant, removeParticipant, updateParticipant,
    saveParticipant, deleteSavedParticipant, addSavedParticipant,
    addAiSuggestedParticipant, generateFourParticipants, inferParticipantDetails,
  };
};
