import { Fragment, useRef } from 'react';
import { ArrowLeft, History, Settings, Shield } from 'lucide-react';
import { DebateState, Participant } from '../types';
import { speakerSlots } from '../speakers';
import { TitleCard } from './TitleCard';
import { OnAirStage } from './OnAirStage';
import { ParticipantAvatar } from './ParticipantAvatar';

interface DebateHeaderProps {
  state: DebateState;
  generatingSpeakerId: string | null;
  /** Looks only: who is being generated right now, unsettled; used for the opening shot and the seats' preview tally. */
  openingSpeakerId?: string | null;
  goBack: () => void;
  openSettings: () => void;
  openHistory: () => void;
  onAvatarClick: (participant: Participant) => void;
  /** Looks only: the room is answering the user, so the stage holds the wide shot. */
  isUserResponding?: boolean;
  /** Looks only: how many remarks the monitor has shown (useOnAirQueue). */
  onAirCount?: number;
}

export function DebateHeader({ state, generatingSpeakerId, openingSpeakerId, goBack, openSettings,
  openHistory, onAvatarClick, isUserResponding = false, onAirCount = state.messages.length }: DebateHeaderProps) {
  const topicRef = useRef<HTMLHeadingElement>(null);
  // The plate of whoever is on the monitor is lit red; the one up next shows the green preview tally:
  // a remark already waiting in line (or held for 次の発言) says who is next, otherwise whoever is
  // being generated. The plate is not debounced: green then red is a switcher's normal take.
  const onAirSpeaker = state.messages[Math.min(onAirCount, state.messages.length) - 1]?.participantId;
  const rawThinker = openingSpeakerId !== undefined ? openingSpeakerId : generatingSpeakerId;
  const previewId = state.messages[onAirCount]?.participantId ?? state.pendingMessage?.participantId ?? rawThinker;
  const thinkingId = previewId !== onAirSpeaker ? previewId : null;
  const speakerId = onAirSpeaker ?? generatingSpeakerId;
  const seats = seatOrder(state.participants);
  const colours = speakerSlots(state.participants);
  const versus = seats.length === 2 && !seats.some(person => person.isModerator);

  return (
    <header className="studio-header">
      <nav className="studio-tools" aria-label="討論メニュー">
        <button className="icon-btn" onClick={goBack} aria-label="議題選択に戻る"><ArrowLeft size={20} /></button>
        <span className="studio-tools-gap" aria-hidden="true" />
        <button className="icon-btn" onClick={openHistory} aria-label="履歴"><History size={20} /></button>
        <button className="icon-btn" onClick={() => openSettings()} aria-label="設定"><Settings size={20} /></button>
      </nav>
      <OnAirStage state={state} seats={seats}
        generatingSpeakerId={state.messages.length === 0 && openingSpeakerId !== undefined ? openingSpeakerId : generatingSpeakerId}
        isUserResponding={isUserResponding} onAirCount={onAirCount} topicRef={topicRef} />
      {/* ひな壇: a name plate per seat on one desk, each with its tally. */}
      <div className="studio-seats" data-layout={versus ? 'versus' : 'row'} data-count={seats.length}>
        {seats.map((person, index) => {
          const live = speakerId === person.id;
          return (
            <Fragment key={person.id}>
              {versus && index === 1 && <span className="studio-vs" aria-hidden="true">対</span>}
              <button onClick={() => onAvatarClick(person)}
                className="studio-seat" data-speaker={colours.get(person.id)}
                data-speaking={live}
                data-tally={thinkingId === person.id ? 'thinking' : live ? 'on' : 'off'}
                data-moderator={person.isModerator ? 'true' : undefined}
                aria-current={live ? 'true' : undefined}>
                <span className="tally" aria-hidden="true" />
                <span className="studio-initial avatar" aria-hidden="true">
                  <ParticipantAvatar url={person.avatarUrl} name="">
                    {Array.from(person.name)[0]}
                  </ParticipantAvatar>
                </span>
                <span className="studio-seat-text">
                  <strong>{person.name}</strong>
                  <span className="studio-role">
                    {person.isModerator && <Shield size={12} aria-hidden="true" />}
                    {person.isModerator ? '司会' : person.role}
                  </span>
                </span>
              </button>
            </Fragment>
          );
        })}
      </div>
      <TitleCard topic={state.topic} sessionId={state.sessionId} targetRef={topicRef} />
    </header>
  );
}

/** Debaters keep their order; a moderator takes the middle seat. */
function seatOrder(participants: Participant[]) {
  const debaters = participants.filter(person => !person.isModerator);
  const moderators = participants.filter(person => person.isModerator);
  const middle = Math.ceil(debaters.length / 2);
  return [...debaters.slice(0, middle), ...moderators, ...debaters.slice(middle)];
}
