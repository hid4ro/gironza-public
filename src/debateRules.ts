import type { DebateState, Message, Participant } from './types';

export function mentionsParticipant(text: string, participant: Participant): boolean {
  const name = participant.name.trim();
  return !!name && (text.includes(name) || name.split(/[\s・]+/)
    .some(part => part.length >= 2 && text.includes(part)));
}

export function nextAddressedParticipant(messages: Message[], participants: Participant[]) {
  let index = messages.length - 1;
  while (index >= 0 && messages[index].participantId !== 'user') index--;
  if (index < 0) return undefined;
  const addressed = participants.filter(person => mentionsParticipant(messages[index].content, person));
  const replies = messages.slice(index + 1);
  if (replies.some(reply => !addressed.some(person => person.id === reply.participantId))) return undefined;
  return addressed.find(person => !replies.some(reply => reply.participantId === person.id));
}

export function hasUnsavedDebateSetup(state: DebateState, topics: string[], defaultParticipants: Participant[]) {
  const saved = state.history.find(session => session.id === state.sessionId);
  const topicChanged = saved ? saved.topic !== state.topic : !!state.topic.trim() && !topics.includes(state.topic);
  return topicChanged || JSON.stringify(state.participants) !== JSON.stringify(saved?.participants ?? defaultParticipants);
}
