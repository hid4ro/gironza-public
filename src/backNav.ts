// The phone's back button goes to the previous screen inside the app. Every screen or dialog
// open above the setup screen is one browser history entry: the address stays the same and
// history.state only lists the open layers. Back closes the top one; from the setup screen it
// leaves the app as usual.

/** Bottom to top, as the layers are stacked on screen. */
export const LAYERS = ['debate', 'profile', 'history', 'saved', 'settings', 'install', 'tour', 'consent'] as const;
export type LayerKey = (typeof LAYERS)[number];

export interface Layer {
  open: boolean;
  close: () => void;
  /** Brings the layer back when the browser goes forward again. */
  reopen?: () => void;
}

export type HistoryPort = Pick<History, 'state' | 'pushState' | 'replaceState' | 'go'>;

const STATE_KEY = 'gironzaLayers';

/** The open layers an entry stands for; null when the entry is not one of ours. */
export function readLayers(state: unknown): LayerKey[] | null {
  const saved = (state as Record<string, unknown> | null)?.[STATE_KEY];
  return Array.isArray(saved) ? LAYERS.filter(key => saved.includes(key)) : null;
}

export function createBackNav(port: HistoryPort, stallMs = 1000) {
  const layers = new Map<LayerKey, Layer>();
  let travelling: ReturnType<typeof setTimeout> | undefined;
  let queued = false;

  const openLayers = () => LAYERS.filter(key => layers.get(key)?.open);
  const write = (stack: LayerKey[], add = false) => port[add ? 'pushState' : 'replaceState']({ [STATE_KEY]: stack }, '');

  /** Makes the history match the screen: one entry per open layer above this page's first entry. */
  const sync = () => {
    if (travelling) return;
    const wanted = openLayers();
    const here = readLayers(port.state);
    const depth = here?.length ?? 0;
    if (wanted.length < depth) {
      // Closed with its own button: step back over its entry (`pop` hears the arrival).
      travelling = setTimeout(restart, stallMs);
      port.go(wanted.length - depth);
      return;
    }
    const kept = wanted.slice(0, depth);
    if (!here || here.join() !== kept.join()) write(kept);
    for (let size = depth + 1; size <= wanted.length; size++) write(wanted.slice(0, size), true);
  };

  // The browser never stepped back: count from this entry instead.
  const restart = () => {
    travelling = undefined;
    write([]);
    sync();
  };

  return {
    /** A layer opened, closed or went away (null). The history follows once the screen has settled. */
    set(key: LayerKey, layer: Layer | null) {
      if (layer) layers.set(key, layer);
      else layers.delete(key);
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        sync();
      });
    },

    /** popstate: our own step back has arrived, or the person pressed back / forward. */
    pop(state: unknown) {
      if (travelling) {
        clearTimeout(travelling);
        travelling = undefined;
        sync();
        return;
      }
      const target = readLayers(state) ?? [];
      const open = openLayers();
      [...open].reverse().forEach(key => { if (!target.includes(key)) layers.get(key)?.close(); });
      target.forEach(key => { if (!open.includes(key)) layers.get(key)?.reopen?.(); });
      // Once the screen has followed: an entry whose layer could not come back is stepped over.
      setTimeout(sync, 0);
    },
  };
}
