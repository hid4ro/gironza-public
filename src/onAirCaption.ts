// Which part of which remark the monitor's caption is showing right now, so the transcript can
// follow along the way a music app highlights the line being sung.
import { useSyncExternalStore } from 'react';

export interface OnAirCaption {
  /** The message on the monitor. */
  messageId: string;
  /** The caption pages of that message, and the one showing. */
  pages: string[];
  index: number;
}

let current: OnAirCaption | null = null;
const listeners = new Set<() => void>();

export function publishCaption(next: OnAirCaption | null) {
  if (current === next) return;
  if (current && next && current.messageId === next.messageId && current.index === next.index && current.pages === next.pages) return;
  current = next;
  listeners.forEach(listener => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useOnAirCaption = () => useSyncExternalStore(subscribe, () => current, () => null);

const squash = (text: string) => text.replace(/\s+/g, '');

/**
 * Where the showing page sits in the remark's text as the transcript renders it (whitespace
 * removed on both sides): [start, length]. Each page is looked for after the one before, so
 * text the caption keeps but the transcript drops (markdown marks, a link's address) only
 * shifts the search, it does not push every later page out of place. A page that cannot be
 * found whole is placed by its first characters, and failing that right after the last one.
 */
export function locatePage(rendered: string, pages: string[], index: number): [number, number] | null {
  let cursor = 0;
  for (let i = 0; i <= index && i < pages.length; i++) {
    const page = squash(pages[i]);
    if (!page) continue;
    let at = rendered.indexOf(page, cursor);
    let length = page.length;
    let step = length;
    if (at < 0) {
      // Something inside this page reads differently: place it by its start, and let the next
      // page be searched for right after that start rather than after a guessed end.
      const head = page.slice(0, Math.min(8, page.length));
      at = rendered.indexOf(head, cursor);
      if (at < 0) {
        // Not even its start reads the same: mark where the next text begins, and move nothing.
        at = cursor;
        step = 0;
      } else step = head.length;
      length = Math.min(page.length, rendered.length - at);
    }
    if (i === index) return length > 0 && at < rendered.length ? [at, length] : null;
    cursor = at + step;
  }
  return null;
}

/** The showing page inside the remark as the transcript renders it, as a DOM range. */
export function pageRange(container: HTMLElement, caption: OnAirCaption): Range | null {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const spots: [Text, number][] = [];
  let rendered = '';
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    for (let i = 0; i < node.data.length; i++) {
      if (/\s/.test(node.data[i])) continue;
      rendered += node.data[i];
      spots.push([node, i]);
    }
  }
  const found = locatePage(rendered, caption.pages, caption.index);
  if (!found) return null;
  const [start, length] = found;
  const [startNode, startOffset] = spots[start];
  const [endNode, endOffset] = spots[Math.min(start + length, spots.length) - 1];
  const range = document.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset + 1);
  return range;
}
