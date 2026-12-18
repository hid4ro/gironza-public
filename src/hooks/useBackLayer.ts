import { useEffect, useRef } from 'react';
import { IS_DEMO } from '../mode';
import { createBackNav, type LayerKey } from '../backNav';

// The demo runs inside the portfolio page: history entries added there would take over that
// page's back button, so the demo adds none.
const nav = IS_DEMO || typeof window === 'undefined' ? null : createBackNav(window.history);
if (nav) window.addEventListener('popstate', event => nav.pop(event.state));

/** While `open`, the layer has its own history entry and the back button closes it. */
export function useBackLayer(key: LayerKey, open: boolean, close: () => void, reopen?: () => void) {
  const latest = useRef({ close, reopen });
  latest.current = { close, reopen };
  useEffect(() => {
    if (!nav) return;
    nav.set(key, { open, close: () => latest.current.close(), reopen: () => latest.current.reopen?.() });
    return () => nav.set(key, null);
  }, [key, open]);
}
