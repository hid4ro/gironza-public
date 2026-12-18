// One build, two modes. `?mode=demo` opens the portfolio demo and is remembered
// for the tab (sessionStorage), so moving around inside the app keeps it.
// Any other `?mode=` value, or none at all in a fresh tab, opens the app itself.
const MODE_KEY = 'app-mode';

function readDemoFlag(): boolean {
  if (typeof window === 'undefined') return false;
  let fromUrl: string | null = null;
  try {
    fromUrl = new URLSearchParams(window.location.search).get('mode');
  } catch {
    fromUrl = null;
  }
  try {
    if (fromUrl === 'demo') {
      sessionStorage.setItem(MODE_KEY, 'demo');
      return true;
    }
    if (fromUrl !== null) {
      sessionStorage.removeItem(MODE_KEY);
      return false;
    }
    return sessionStorage.getItem(MODE_KEY) === 'demo';
  } catch {
    return fromUrl === 'demo';
  }
}

export const IS_DEMO = readDemoFlag();

/** Shown inside another page (the portfolio's P03). Login providers refuse to open in a frame. */
export const IS_EMBEDDED = (() => {
  try { return typeof window !== 'undefined' && window.self !== window.top; } catch { return true; }
})();

export const WORK_PAGE_URL = 'https://hiromu-works.vercel.app/P03.html';

/** The same deployment opened as the app (used from the demo's "アプリを開く" links). */
export function appUrl(): string {
  const url = new URL(window.location.href);
  url.search = '?mode=app';
  url.hash = '';
  return url.toString();
}
