import { ParticipantAvatar } from './ParticipantAvatar';
import React from 'react';
import { motion } from 'motion/react';
import { UserCircle2, Sparkles, Copy } from 'lucide-react';
import Markdown from 'react-markdown';
import { Message, Participant } from '../types';
import { preferredSpeaker } from '../speakers';

interface MessageBubbleProps {
  msg: Message;
  participant?: Participant;
  isLatest?: boolean;
  onAvatarClick?: (participant: Participant) => void;
  /** Speaker colour 1..6 (looks only). */
  speaker?: number;
  /** Stage side for a debater (looks only). */
  seatSide?: 'left' | 'right';
}

export const MessageBubble: React.FC<MessageBubbleProps> = ({ msg, participant, isLatest = false, onAvatarClick, speaker, seatSide = 'left' }) => {
  const isUser = msg.participantId === 'user';
  const side = isUser ? 'user' : participant?.isModerator ? 'moderator' : seatSide;
  const isSystem = msg.participantId === 'system';
  const colour = speaker ?? preferredSpeaker(participant?.color);

  const Avatar = participant && onAvatarClick ? 'button' : 'div';

  if (isSystem) {
    return (
      <motion.div
        id={`msg-${msg.id}`}
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="studio-summary"
      >
        <div className="studio-summary-head">
          <Sparkles size={16} />
          <span>{msg.participantName}</span>
        </div>
        <button
          onClick={() => {
            navigator.clipboard.writeText(msg.content);
          }}
          className="icon-btn absolute top-2 right-2"
          title="要約をコピー"
          aria-label="要約をコピー"
        >
          <Copy size={18} />
        </button>
        <div className="prose max-w-none mt-3">
          <Markdown skipHtml>{msg.content}</Markdown>
        </div>
      </motion.div>
    );
  }

  const role = isUser ? undefined : participant?.isModerator ? '司会' : participant?.role;

  // One line of the running log: avatar, who and when, then what was said.
  return (
    <div
      id={`msg-${msg.id}`}
      className="studio-message"
      data-side={side}
      data-latest={isLatest || undefined}
      data-speaker={isUser ? undefined : colour}
    >
      {isUser ? (
        <div className="avatar msg-avatar msg-avatar-me" aria-hidden="true"><UserCircle2 size={20} /></div>
      ) : (
        <Avatar
          aria-label={Avatar === 'button' ? `${participant?.name}のプロフィール` : undefined}
          className="avatar msg-avatar"
          onClick={() => participant && onAvatarClick && onAvatarClick(participant)}
        >
          <ParticipantAvatar url={participant?.avatarUrl} name={msg.participantName}>
            {participant?.name ? <span aria-hidden="true">{Array.from(participant.name)[0]}</span>
              : <UserCircle2 size={20} />}
          </ParticipantAvatar>
        </Avatar>
      )}
      <div className="studio-message-body">
        <div className="msg-super">
          <span className="msg-name">{isUser ? 'わたし' : msg.participantName}</span>
          {role && <span className="msg-role">{role}</span>}
          {msg.aiLabel && <span className="msg-ai">{msg.aiLabel}</span>}
          <span className="msg-time">
            {new Date(msg.timestamp).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}
          </span>
        </div>
        <div className="studio-bubble">
          <div className="whitespace-pre-wrap break-words [&_p+p]:mt-2">
            <Markdown skipHtml allowedElements={['p', 'strong', 'em', 'br']} unwrapDisallowed>
              {msg.content}
            </Markdown>
          </div>
        </div>
        {!isUser && msg.mode === 'fallback' && (
          <p className="msg-note">
            固定の回答（AIを使っていません）
          </p>
        )}
      </div>
    </div>
  );
};
