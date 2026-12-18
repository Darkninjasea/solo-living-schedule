/** Present only inside the Windows desktop app (see apps/desktop/preload). */
interface SlsDesktopBridge {
  isDesktop: true;
  info(): Promise<{ version: string; platform: string; serverUrl: string | null }>;
  /** A Windows notification, shown when the app window isn't in front. */
  notify(n: { title: string; body?: string | null; link?: string | null }): Promise<string>;
  /** Called with an app path when a notification is clicked. Returns an unsubscribe. */
  onNavigate(callback: (path: string) => void): () => void;
}

interface Window {
  slsDesktop?: SlsDesktopBridge;
}
