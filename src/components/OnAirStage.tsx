import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import Markdown from 'react-markdown';
import { DebateState, Participant } from '../types';
import { speakerSides, speakerSlots } from '../speakers';
import { ParticipantAvatar } from './ParticipantAvatar';
import { captionText } from '../onAirQueue';
import { publishCaption } from '../onAirCaption';
import { Cpu } from 'lucide-react';

// Looks only: the programme monitor. It shows one shot at a time, cut from the
// debate state (the remark on air, who is thinking), with the broadcast graphics
// over it: the topic as a side super, the live mark and the elapsed clock, the
// programme bug, the speaker's name super and their words as a caption. The
// transcript (MessageList) stays the full record; the picture is aria-hidden.

type Shot =
  | { kind: 'person'; person: Participant; key: string }
  | { kind: 'wide'; key: string }
  | { kind: 'flip'; key: string; title: string; content: string };

type Caption =
  | { kind: 'line'; key: string; text: string; voice?: boolean }
  | { kind: 'thinking'; key: string; text: string };

interface OnAirStageProps {
  state: DebateState;
  seats: Participant[];
  generatingSpeakerId: string | null;
  isUserResponding: boolean;
  /** How many remarks have reached the monitor (useOnAirQueue); the last of them is on air. */
  onAirCount: number;
  topicRef: RefObject<HTMLHeadingElement | null>;
  children?: ReactNode;
}

export function OnAirStage({ state, seats, generatingSpeakerId, isUserResponding, onAirCount, topicRef, children }: OnAirStageProps) {
  const colours = speakerSlots(state.participants);
  const sides = speakerSides(state.participants);
  const working = ((state.isDebating && !state.isFinished) || isUserResponding) && !state.pendingMessage;
  const thinker = working && !isUserResponding ? state.participants.find(p => p.id === generatingSpeakerId) : undefined;
  const latest = state.messages[Math.min(onAirCount, state.messages.length) - 1];
  const caughtUp = onAirCount >= state.messages.length;

  let shot: Shot = { kind: 'wide', key: 'wide' };
  let caption: Caption | undefined;
  let superName: { name: string; role?: string; ai?: string; speaker?: number; voice?: boolean; key: string } | undefined;

  if (!latest) {
    // Nothing on air yet: after the title card, the first speaker's shot while they think.
    if (working) {
      if (thinker) shot = { kind: 'person', person: thinker, key: thinker.id };
      caption = { kind: 'thinking', key: `thinking-${thinker?.id ?? 'room'}`, text: isUserResponding ? 'あなたの意見を反映中...' : 'AIが思考中...' };
      if (thinker) superName = { name: thinker.name, role: thinker.isModerator ? '司会' : thinker.role, speaker: colours.get(thinker.id), key: thinker.id };
    }
  } else if (latest.participantId === 'system') {
    shot = { kind: 'flip', key: `flip-${latest.id}`, title: latest.participantName, content: latest.content };
  } else if (latest.participantId === 'user') {
    caption = { kind: 'line', key: latest.id, text: latest.content, voice: true };
    superName = { name: 'わたし', voice: true, key: 'user' };
  } else {
    // A remark stays on air until the next one goes up: the camera never cuts to someone thinking.
    const person = state.participants.find(p => p.id === latest.participantId);
    if (person) shot = { kind: 'person', person, key: person.id };
    caption = { kind: 'line', key: latest.id, text: latest.content };
    superName = {
      name: person?.name ?? latest.participantName,
      role: person ? (person.isModerator ? '司会' : person.role) : undefined,
      // The speaker's own AI, when one wrote this line; the default AI shows no tag.
      ai: latest.aiLabel,
      speaker: colours.get(latest.participantId),
      key: latest.participantId,
    };
  }
  // Who is thinking shows in a corner, and on their name plate's tally.
  const next = latest && caughtUp ? thinker : undefined;

  // Hold the last shot for the length of the cut.
  const [outgoing, setOutgoing] = useState<Shot>();
  const shown = useRef<Shot>(shot);
  useEffect(() => {
    const previous = shown.current;
    shown.current = shot;
    if (previous.key === shot.key) return;
    setOutgoing(previous);
    const timer = window.setTimeout(() => setOutgoing(undefined), 320);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shot.key]);

  const renderShot = (view: Shot, under: boolean) => {
    const layer = under ? 'onair-shot onair-shot-out' : 'onair-shot';
    if (view.kind === 'person') {
      const side = view.person.isModerator ? 'moderator' : sides.get(view.person.id);
      return (
        <div key={view.key} className={layer} data-side={side} data-speaker={colours.get(view.person.id)}>
          <Figure person={view.person} />
        </div>
      );
    }
    if (view.kind === 'wide') return (
      <div key={view.key} className={`${layer} onair-wide`} data-count={seats.length}>
        <div className="onair-row">
          {seats.map(person => (
            <div key={person.id} className="onair-seat" data-speaker={colours.get(person.id)}
              data-moderator={person.isModerator ? 'true' : undefined}>
              <Figure person={person} small />
            </div>
          ))}
        </div>
        <div className="onair-desk" />
      </div>
    );
    return (
      <div key={view.key} className={`${layer} onair-flipshot`}>
        <FlipBoard title={view.title} content={view.content} />
      </div>
    );
  };

  return (
    <section className="onair" data-shot={shot.kind} data-finished={(state.isFinished && caughtUp) || undefined}>
      <div className="onair-monitor">
      <div className="onair-picture" aria-hidden="true">
        {/* The outgoing shot stays underneath while the new one settles: a cut never shows black. */}
        {outgoing && outgoing.key !== shot.key && renderShot(outgoing, true)}
        {renderShot(shot, false)}
      </div>

      <div className="onair-top">
        <div className="onair-slate">
          <p className="onair-live" aria-hidden="true">
            <span className="onair-lamp" />
            <span>生放送</span>
            <ElapsedClock state={state} ended={state.isFinished && caughtUp} />
          </p>
          <h2 ref={topicRef} className="studio-topic">{state.topic}</h2>
        </div>
        <div className="onair-corner">
          <p className="onair-bug" aria-hidden="true">Gironza</p>
          {next && (
            <p key={next.id} className="onair-next" data-speaker={colours.get(next.id)} aria-hidden="true">
              <span className="tally" data-tally="thinking" />
              <span>次</span>
              <strong>{next.name}</strong>
            </p>
          )}
        </div>
      </div>

      {(superName || caption) && (
        <div className="onair-lower" aria-hidden="true">
          {superName && (
            <p key={superName.key} className="onair-super" data-speaker={superName.speaker} data-voice={superName.voice || undefined}>
              <span className="onair-super-name"><span className="onair-super-band" /><span>{superName.name}</span></span>
              {superName.role && <span className="onair-super-role">{superName.role}</span>}
              {superName.ai && <span className="onair-super-ai"><Cpu aria-hidden="true" /><span>{superName.ai}</span></span>}
            </p>
          )}
          {caption && <CaptionPlate key={caption.key} caption={caption} secondsPerChar={state.readingSpeed} />}
        </div>
      )}
      </div>
      {children}
    </section>
  );
}

/**
 * The summary board: as much of the summary as the picture holds. When there is more,
 * the board fades out at its foot and says the rest is in the transcript, where the
 * full summary is always kept.
 */
function FlipBoard({ title, content }: { title: string; content: string }) {
  const boardRef = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);

  useLayoutEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const measure = () => setMore(board.scrollHeight - board.clientHeight > 4);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    return () => observer.disconnect();
  }, [content]);

  return (
    <div ref={boardRef} className="onair-flip" data-more={more || undefined}>
      <p className="onair-flip-title">{title}</p>
      <div className="onair-flip-body">
        <Markdown skipHtml components={flipHeadings}>{content}</Markdown>
      </div>
      {more && <p className="onair-flip-more">続きは記録で</p>}
    </div>
  );
}

// The flip repeats the summary from the transcript, so its heads are set as plain lines.
const flipHead = ({ children }: { children?: ReactNode }) => <p className="onair-flip-head">{children}</p>;
const flipHeadings = { h1: flipHead, h2: flipHead, h3: flipHead, h4: flipHead };

/** A head-and-shoulders shot: the speaker's colour, their portrait or initial. */
function Figure({ person, small = false }: { person: Participant; small?: boolean }) {
  return (
    <div className={small ? 'onair-figure onair-figure-sm' : 'onair-figure'}>
      <span className="onair-shoulders" />
      <span className="onair-head">
        <ParticipantAvatar url={person.avatarUrl} name={person.name}>
          <span>{Array.from(person.name)[0]}</span>
        </ParticipantAvatar>
      </span>
    </div>
  );
}

/**
 * Time on air: from the first line to now. It stops when the debate has ended and the
 * monitor has shown its last remark; a debate opened already finished shows its first-to-last span.
 */
function ElapsedClock({ state, ended }: { state: DebateState; ended: boolean }) {
  const start = state.messages[0]?.timestamp;
  const [now, setNow] = useState(() => Date.now());
  const ticked = useRef(false);
  useEffect(() => {
    if (!start || ended) return;
    ticked.current = true;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [start, ended]);
  const end = ended && !ticked.current ? state.messages.at(-1)?.timestamp : undefined;
  const seconds = start ? Math.max(0, Math.floor(((end ?? now) - start) / 1000)) : 0;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return <span className="onair-clock">{h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`}</span>;
}

/**
 * The caption (telop). A line that will not fit the plate is split at sentence
 * ends into pages that follow one another, the way a long remark is captioned
 * on air; the full text is always in the transcript.
 */
function CaptionPlate({ caption, secondsPerChar }: { caption: Caption; secondsPerChar: number }) {
  const plateRef = useRef<HTMLDivElement>(null);
  const [budget, setBudget] = useState(60);
  const [page, setPage] = useState(0);
  const [paused, setPaused] = useState(false);

  useLayoutEffect(() => {
    const plate = plateRef.current;
    if (!plate) return;
    const measure = () => {
      const style = getComputedStyle(plate);
      const size = parseFloat(style.fontSize) || 16;
      const width = plate.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const lines = Number(style.getPropertyValue('--caption-lines')) || 3;
      setBudget(Math.max(24, Math.floor((width / size) * 0.9) * lines - 2));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(plate);
    return () => observer.disconnect();
  }, []);

  const text = caption.text;
  const pages = useMemo(() => caption.kind === 'line' ? paginate(text, budget) : [text], [caption.kind, text, budget]);
  const current = Math.min(page, pages.length - 1);
  // Each page is up for its own reading time, so the last page ends as the remark's time on air does.
  const dwell = Math.max(600, Array.from(pages[current] ?? '').length * secondsPerChar * 1000);

  useEffect(() => {
    if (paused || current >= pages.length - 1) return;
    const timer = window.setTimeout(() => setPage(current + 1), dwell);
    return () => window.clearTimeout(timer);
  }, [paused, current, pages.length, dwell, caption.key]);

  // The transcript follows the page on the monitor (lyrics style).
  useEffect(() => {
    publishCaption(caption.kind === 'line' ? { messageId: caption.key, pages, index: current } : null);
  }, [caption.kind, caption.key, pages, current]);
  useEffect(() => () => publishCaption(null), []);

  const length = pages[current]?.length ?? 0;
  return (
    <div ref={plateRef} className="onair-caption" data-kind={caption.kind} data-voice={caption.kind === 'line' && caption.voice ? 'true' : undefined}
      data-size={length <= 26 ? 'l' : length <= 48 ? 'm' : 's'}
      onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)}>
      {caption.kind === 'thinking' && <span className="tally" data-tally="thinking" />}
      <p key={`${caption.key}-${current}`} className="onair-caption-text" data-first={current === 0 || undefined}>{pages[current]}</p>
      {pages.length > 1 && (
        <span className="onair-pages">
          {pages.map((_, index) => (
            <span key={index} className="onair-page" data-state={index < current ? 'done' : index === current ? 'now' : 'next'}>
              {index === current && current < pages.length - 1 && !paused && (
                <span key={`${caption.key}-${current}`} className="onair-page-fill" style={{ animationDuration: `${dwell}ms` }} />
              )}
            </span>
          ))}
        </span>
      )}
    </div>
  );
}

/** Splits a remark into caption pages of at most `budget` characters, at sentence ends where it can. */
export function paginate(raw: string, budget: number): string[] {
  const text = captionText(raw);
  if (text.length <= budget) return [text];
  const sentences = text.match(/[^。！？!?]+(?:[。！？!?]+[」』）)]*\s*)|[^。！？!?]+$/g) ?? [text];
  const pieces: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= budget) { pieces.push(sentence); continue; }
    const clauses = sentence.match(/[^、，,]+[、，,]?\s*/g) ?? [sentence];
    let run = '';
    for (const clause of clauses) {
      if ((run + clause).length <= budget) { run += clause; continue; }
      if (run) pieces.push(run);
      run = clause;
      while (run.length > budget) { pieces.push(run.slice(0, budget)); run = run.slice(budget); }
    }
    if (run) pieces.push(run);
  }
  // Even the pages out: a short last page joins the one before when it fits.
  const pages: string[] = [];
  for (const piece of pieces) {
    const last = pages.at(-1);
    if (last !== undefined && (last + piece).length <= budget) pages[pages.length - 1] = last + piece;
    else pages.push(piece);
  }
  return pages.map(page => page.trim()).filter(Boolean);
}
