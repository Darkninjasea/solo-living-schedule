/**
 * SOLO LIVING SCHEDULE for Windows: the Electron main process.
 *
 * The window shows the same web app the browser does, loaded from the owner's own server, so the
 * desktop and web share every feature and the one API. This process adds what a browser tab
 * can't: native notifications that arrive while the window is in the tray, a first-run screen to
 * choose the server, and strict rules about what the window may load, open and ask for.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  session,
  shell,
  Tray,
  type IpcMainInvokeEvent,
} from 'electron';
import {
  decideWindowOpen,
  isAllowedNavigation,
  isAllowedPermission,
  normalizeServerUrl,
  parseSettings,
  safeAppPath,
  type DesktopSettings,
} from './policy';

const APP_NAME = 'SOLO LIVING SCHEDULE';
const APP_ID = 'com.sololivingschedule.desktop';
/** One persistent storage area: sign-in cookie, saved screens, the app shell for offline use. */
const PARTITION = 'persist:sls';
/**
 * Test mode records notifications and external links instead of showing or opening them.
 * Never in an installed (packaged) app.
 */
const TEST = process.env.SLS_DESKTOP_TEST === '1' && !app.isPackaged;

if (process.env.SLS_DESKTOP_USER_DATA) app.setPath('userData', process.env.SLS_DESKTOP_USER_DATA);
app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

const rendererDir = join(__dirname, '..', 'renderer');
const localPrefix = `${pathToFileURL(rendererDir).href}/`;
const iconPath = join(rendererDir, 'icon.png');
const settingsPath = () => join(app.getPath('userData'), 'settings.json');

interface TestRecord {
  notifications: Array<{ title: string; body: string; shown: boolean }>;
  external: string[];
  blocked: string[];
}
const testRecord: TestRecord = { notifications: [], external: [], blocked: [] };
if (TEST) (globalThis as { __sls?: TestRecord }).__sls = testRecord;

// ── Settings ────────────────────────────────────────────────────────────────

let settings: DesktopSettings = loadSettings();

function loadSettings(): DesktopSettings {
  let text: string | null = null;
  try {
    text = readFileSync(settingsPath(), 'utf8');
  } catch {
    // First run.
  }
  const parsed = parseSettings(text);
  // A managed install (or a test) can preset the server.
  const preset = process.env.SLS_SERVER_URL ? normalizeServerUrl(process.env.SLS_SERVER_URL) : null;
  if (preset?.ok) parsed.serverUrl = preset.origin;
  return parsed;
}

/** Written atomically, readable only by this Windows account (the user profile folder). */
function saveSettings(next: DesktopSettings): void {
  settings = next;
  mkdirSync(app.getPath('userData'), { recursive: true });
  const tmp = `${settingsPath()}.tmp`;
  writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, settingsPath());
}

const serverOrigin = () => settings.serverUrl;

// ── Window ──────────────────────────────────────────────────────────────────

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;

const localPage = (name: 'setup.html' | 'offline.html', query = '') =>
  `${pathToFileURL(join(rendererDir, name)).href}${query}`;

function loadApp(): void {
  if (!win) return;
  const origin = serverOrigin();
  if (!origin) {
    void win.loadURL(localPage('setup.html'));
    return;
  }
  void win.loadURL(`${origin}/`);
}

function openExternal(url: string): void {
  if (TEST) {
    testRecord.external.push(url);
    return;
  }
  void shell.openExternal(url);
}

function createWindow(): BrowserWindow {
  const b = settings.bounds;
  const w = new BrowserWindow({
    title: APP_NAME,
    width: b?.width ?? 1280,
    height: b?.height ?? 820,
    x: b?.x,
    y: b?.y,
    minWidth: 400,
    minHeight: 500,
    show: false,
    backgroundColor: '#050914',
    icon: nativeImage.createFromPath(iconPath),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      // The page gets no Node.js: only the small bridge the preload script exposes.
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: true,
      partition: PARTITION,
      devTools: !app.isPackaged || TEST,
    },
  });
  if (b?.maximized) w.maximize();
  w.once('ready-to-show', () => w.show());

  const guard = (event: Electron.Event, url: string) => {
    if (isAllowedNavigation(url, serverOrigin(), localPrefix)) return;
    event.preventDefault();
    testRecord.blocked.push(url);
    const decision = decideWindowOpen(url, serverOrigin());
    if (decision.action === 'external') openExternal(decision.url);
  };
  w.webContents.on('will-navigate', guard);
  w.webContents.on('will-redirect', guard);
  w.webContents.on('will-frame-navigate', (event) => {
    if (!event.isMainFrame && !isAllowedNavigation(event.url, serverOrigin(), localPrefix)) {
      event.preventDefault();
      testRecord.blocked.push(event.url);
    }
  });
  w.webContents.setWindowOpenHandler(({ url }) => {
    const decision = decideWindowOpen(url, serverOrigin());
    if (decision.action === 'external') openExternal(decision.url);
    else if (decision.action === 'same-window') void w.loadURL(decision.url);
    else testRecord.blocked.push(url);
    return { action: 'deny' };
  });

  // The server can't be reached and nothing is saved for offline use yet: say so, offer a retry.
  w.webContents.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === -3 || url.startsWith('file:')) return;
    const query = `?server=${encodeURIComponent(serverOrigin() ?? '')}&reason=${encodeURIComponent(description)}`;
    void w.loadURL(localPage('offline.html', query));
  });

  let saveTimer: NodeJS.Timeout | null = null;
  const rememberBounds = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (w.isDestroyed() || w.isMinimized()) return;
      const r = w.getNormalBounds();
      saveSettings({ ...settings, bounds: { ...r, maximized: w.isMaximized() } });
    }, 800);
  };
  w.on('resize', rememberBounds);
  w.on('move', rememberBounds);

  // Closing keeps the app in the tray so reminders still arrive; Quit ends it.
  w.on('close', (event) => {
    if (!quitting && settings.closeToTray && tray) {
      event.preventDefault();
      w.hide();
    }
  });
  w.on('closed', () => {
    win = null;
  });
  return w;
}

function showWindow(): void {
  if (!win) {
    win = createWindow();
    loadApp();
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// ── Session rules ───────────────────────────────────────────────────────────

/** A strict policy for pages that come without one (the server sends its own). */
const FALLBACK_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

function hardenSession(): void {
  const ses = session.fromPartition(PARTITION);
  ses.setPermissionRequestHandler((_wc, permission, callback, details) =>
    callback(isAllowedPermission(permission, details.requestingUrl, serverOrigin())),
  );
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) =>
    isAllowedPermission(permission, requestingOrigin, serverOrigin()),
  );
  // The window talks to its own server and nothing else.
  ses.webRequest.onBeforeRequest((details, callback) => {
    const url = details.url;
    const allowed =
      url.startsWith('file:') ||
      url.startsWith('data:') ||
      url.startsWith('blob:') ||
      url.startsWith('devtools:') ||
      (serverOrigin() !== null && url.startsWith(`${serverOrigin()}/`)) ||
      // The first-run screen checks an address before it is saved.
      (pendingCheck !== null && url.startsWith(`${pendingCheck}/`));
    if (!allowed) testRecord.blocked.push(url);
    callback({ cancel: !allowed });
  });
  ses.webRequest.onHeadersReceived((details, callback) => {
    const headers = details.responseHeaders ?? {};
    const hasCsp = Object.keys(headers).some((h) => h.toLowerCase() === 'content-security-policy');
    if (!hasCsp && details.resourceType === 'mainFrame' && !details.url.startsWith('file:')) {
      headers['Content-Security-Policy'] = [FALLBACK_CSP];
    }
    callback({ responseHeaders: headers });
  });
}

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

// ── Bridge (IPC) ────────────────────────────────────────────────────────────

let pendingCheck: string | null = null;

const fromLocalPage = (e: IpcMainInvokeEvent) => (e.senderFrame?.url ?? '').startsWith(localPrefix);
const fromServerPage = (e: IpcMainInvokeEvent) => {
  try {
    return serverOrigin() !== null && new URL(e.senderFrame?.url ?? '').origin === serverOrigin();
  } catch {
    return false;
  }
};
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

ipcMain.handle('desktop:info', () => ({
  version: app.getVersion(),
  platform: process.platform,
  serverUrl: serverOrigin(),
}));

ipcMain.handle('desktop:notify', (event, n: unknown) => {
  if (!fromServerPage(event) || !n || typeof n !== 'object') return 'refused';
  const r = n as Record<string, unknown>;
  const title = text(r.title, 200);
  const body = text(r.body, 500);
  const link = safeAppPath(r.link);
  if (!title) return 'refused';
  // While the person is looking at the app, the in-app message is enough.
  const visible = win !== null && win.isVisible() && win.isFocused();
  if (TEST) testRecord.notifications.push({ title, body, shown: !visible });
  if (visible || TEST || !Notification.isSupported()) return visible ? 'in-app' : 'shown';
  const note = new Notification({ title, body, icon: iconPath, silent: false });
  note.on('click', () => {
    showWindow();
    if (link) win?.webContents.send('desktop:navigate', link);
  });
  note.show();
  return 'shown';
});

ipcMain.handle('setup:get', (event) =>
  fromLocalPage(event) ? { serverUrl: serverOrigin() } : null,
);

/** Checks an address: it must answer like a SOLO LIVING SCHEDULE server. */
ipcMain.handle('setup:test', async (event, input: unknown) => {
  if (!fromLocalPage(event)) return { ok: false, error: 'Refused.' };
  const result = normalizeServerUrl(text(input, 500));
  if (!result.ok) return result;
  pendingCheck = result.origin;
  try {
    const res = await session
      .fromPartition(PARTITION)
      .fetch(`${result.origin}/api/v1/system/health`, { signal: AbortSignal.timeout(10_000) });
    const body = (await res.json().catch(() => null)) as {
      status?: string;
      version?: string;
    } | null;
    if (!body || (body.status !== 'ok' && body.status !== 'degraded')) {
      return {
        ok: false,
        error: 'That address answers, but not like a SOLO LIVING SCHEDULE server.',
      };
    }
    if (body.status === 'degraded') {
      return {
        ok: false,
        error: 'The server is running but can’t reach its database. Try again later.',
      };
    }
    return { ok: true, origin: result.origin, version: body.version ?? null };
  } catch {
    return {
      ok: false,
      error: 'No answer from that address. Check it, and that the server is running.',
    };
  } finally {
    pendingCheck = null;
  }
});

ipcMain.handle('setup:save', (event, input: unknown) => {
  if (!fromLocalPage(event)) return { ok: false, error: 'Refused.' };
  const result = normalizeServerUrl(text(input, 500));
  if (!result.ok) return result;
  saveSettings({ ...settings, serverUrl: result.origin });
  setTimeout(loadApp, 0);
  return { ok: true, origin: result.origin };
});

ipcMain.handle('offline:retry', (event) => {
  if (fromLocalPage(event)) setTimeout(loadApp, 0);
});
ipcMain.handle('offline:change-server', (event) => {
  if (fromLocalPage(event)) void win?.loadURL(localPage('setup.html'));
});

// ── Menu and tray ───────────────────────────────────────────────────────────

function buildMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'File',
      submenu: [
        { label: 'Change server…', click: () => void win?.loadURL(localPage('setup.html')) },
        {
          label: 'Keep running in the tray when closed',
          type: 'checkbox',
          checked: settings.closeToTray,
          click: (item) => saveSettings({ ...settings, closeToTray: item.checked }),
        },
        { type: 'separator' },
        {
          label: 'Quit',
          accelerator: 'CmdOrCtrl+Q',
          click: () => {
            quitting = true;
            app.quit();
          },
        },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } as const]),
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: `About ${APP_NAME}`,
          click: () =>
            void dialog.showMessageBox({
              type: 'info',
              title: APP_NAME,
              message: APP_NAME,
              detail: `Version ${app.getVersion()}\nServer: ${serverOrigin() ?? 'not set'}\n\nYour day. Your money. Your life.`,
            }),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function buildTray(): void {
  const image = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  if (image.isEmpty()) return;
  tray = new Tray(image);
  tray.setToolTip(APP_NAME);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open', click: showWindow },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on('click', showWindow);
}

// ── Updates ─────────────────────────────────────────────────────────────────

/**
 * The interface updates with the server (and its service worker). The shell itself checks for
 * a new installer only when the build was published with an update feed (app-update.yml).
 */
async function checkForUpdates(): Promise<void> {
  if (!app.isPackaged || TEST) return;
  try {
    const { existsSync } = await import('node:fs');
    if (!existsSync(join(process.resourcesPath, 'app-update.yml'))) return;
    const { autoUpdater } = await import('electron-updater');
    autoUpdater.autoInstallOnAppQuit = true;
    await autoUpdater.checkForUpdatesAndNotify();
  } catch {
    // An unreachable update feed never stops the app.
  }
}

// ── Start ───────────────────────────────────────────────────────────────────

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  app.whenReady().then(() => {
    hardenSession();
    buildMenu();
    if (!TEST) buildTray();
    win = createWindow();
    loadApp();
    void checkForUpdates();
  });
  app.on('before-quit', () => {
    quitting = true;
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('activate', showWindow);
}
