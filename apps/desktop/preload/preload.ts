/**
 * The only bridge between the page and the desktop shell. Runs sandboxed with context isolation:
 * the page sees a few plain functions, never ipcRenderer, Node.js or Electron itself.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);

contextBridge.exposeInMainWorld('slsDesktop', {
  isDesktop: true,
  info: (): Promise<{ version: string; platform: string; serverUrl: string | null }> =>
    ipcRenderer.invoke('desktop:info'),
  /** A Windows notification; shown only when the window isn't in front. */
  notify: (n: { title: string; body?: string | null; link?: string | null }): Promise<string> =>
    ipcRenderer.invoke('desktop:notify', {
      title: str(n?.title, 200),
      body: str(n?.body, 500) ?? '',
      link: str(n?.link, 500) ?? null,
    }),
  /** Called with an app path ("/tasks") when a notification is clicked. */
  onNavigate: (callback: (path: string) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, path: unknown) => {
      if (typeof path === 'string') callback(path);
    };
    ipcRenderer.on('desktop:navigate', handler);
    return () => ipcRenderer.removeListener('desktop:navigate', handler);
  },
});

// The first-run and offline screens are the shell's own local pages; only they get these.
if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('slsSetup', {
    get: (): Promise<{ serverUrl: string | null } | null> => ipcRenderer.invoke('setup:get'),
    test: (url: string) => ipcRenderer.invoke('setup:test', str(url, 500) ?? ''),
    save: (url: string) => ipcRenderer.invoke('setup:save', str(url, 500) ?? ''),
    retry: () => ipcRenderer.invoke('offline:retry'),
    changeServer: () => ipcRenderer.invoke('offline:change-server'),
  });
}
