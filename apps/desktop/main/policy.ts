/**
 * The desktop shell's security rules, kept free of Electron so they can be unit-tested:
 * which server addresses are accepted, where the window may navigate, and what a page may open.
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** Private network ranges where plain http is allowed (a server on the same Wi-Fi). */
function isPrivateHost(host: string): boolean {
  if (LOCAL_HOSTS.has(host)) return true;
  const m = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return host.endsWith('.local');
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export type ServerUrlResult = { ok: true; origin: string } | { ok: false; error: string };

/**
 * Accepts "https://schedule.example.com", "schedule.example.com" (https is assumed), or plain
 * http for this computer and private network addresses only. Returns the bare origin.
 */
export function normalizeServerUrl(input: string): ServerUrlResult {
  const raw = input.trim();
  if (!raw) return { ok: false, error: 'Enter the address of your SOLO LIVING SCHEDULE server.' };
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return { ok: false, error: 'That is not a web address.' };
  }
  if (url.username || url.password) {
    return { ok: false, error: 'Leave the user name and password out of the address.' };
  }
  if (url.protocol === 'http:') {
    if (!isPrivateHost(url.hostname)) {
      return {
        ok: false,
        error:
          'Use https:// for a server on the internet. Plain http is only allowed on this computer or your home network.',
      };
    }
  } else if (url.protocol !== 'https:') {
    return { ok: false, error: 'The address must start with https://' };
  }
  return { ok: true, origin: url.origin };
}

/** The window only ever shows the server's own pages and the shell's local pages. */
export function isAllowedNavigation(
  target: string,
  serverOrigin: string | null,
  localPrefix: string,
): boolean {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return false;
  }
  if (url.protocol === 'file:') return target.startsWith(localPrefix);
  return serverOrigin !== null && url.origin === serverOrigin;
}

export type OpenDecision =
  { action: 'deny' } | { action: 'external'; url: string } | { action: 'same-window'; url: string };

/**
 * A page asking for a new window: the server's own pages open in the main window; https and
 * http links (and mailto:) open in the person's browser; everything else is refused.
 */
export function decideWindowOpen(target: string, serverOrigin: string | null): OpenDecision {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return { action: 'deny' };
  }
  if (serverOrigin !== null && url.origin === serverOrigin)
    return { action: 'same-window', url: url.href };
  if (url.protocol === 'https:' || url.protocol === 'http:' || url.protocol === 'mailto:') {
    return { action: 'external', url: url.href };
  }
  return { action: 'deny' };
}

/** Only notifications are granted, and only to the server's own pages. */
export function isAllowedPermission(
  permission: string,
  requestingUrl: string,
  serverOrigin: string | null,
): boolean {
  if (permission !== 'notifications') return false;
  try {
    return serverOrigin !== null && new URL(requestingUrl).origin === serverOrigin;
  } catch {
    return false;
  }
}

/** A notification's link must be a path inside the app ("/tasks"), never a full address. */
export function safeAppPath(link: unknown): string | null {
  if (typeof link !== 'string' || !link.startsWith('/') || link.startsWith('//')) return null;
  if (link.length > 500 || /[\s\\]/.test(link)) return null;
  return link;
}

export interface DesktopSettings {
  serverUrl: string | null;
  closeToTray: boolean;
  bounds: { x?: number; y?: number; width: number; height: number; maximized: boolean } | null;
}

export const DEFAULT_SETTINGS: DesktopSettings = {
  serverUrl: null,
  closeToTray: true,
  bounds: null,
};

/** Reads the settings file defensively: anything unexpected falls back to the default. */
export function parseSettings(text: string | null): DesktopSettings {
  if (!text) return { ...DEFAULT_SETTINGS };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
  const r = raw as Record<string, unknown>;
  const server = typeof r.serverUrl === 'string' ? normalizeServerUrl(r.serverUrl) : null;
  const b = r.bounds as Record<string, unknown> | null | undefined;
  const num = (v: unknown, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? Math.round(v) : undefined;
  const width = num(b?.width, 400, 10_000);
  const height = num(b?.height, 300, 10_000);
  return {
    serverUrl: server?.ok ? server.origin : null,
    closeToTray: typeof r.closeToTray === 'boolean' ? r.closeToTray : true,
    bounds:
      width && height
        ? {
            x: num(b?.x, -20_000, 20_000),
            y: num(b?.y, -20_000, 20_000),
            width,
            height,
            maximized: b?.maximized === true,
          }
        : null,
  };
}
