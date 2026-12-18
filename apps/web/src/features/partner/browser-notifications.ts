/**
 * Browser notifications are a per-device choice (the browser asks for permission on each
 * device), so the switch is kept on this device as well as in the account's preferences.
 */
const KEY = 'sls.browserNotifications';

export function readBrowserPreference(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

export function writeBrowserPreference(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // Storage blocked: the switch simply won't be remembered on this device.
  }
}

export function browserNotificationsSupported(): boolean {
  return typeof Notification !== 'undefined';
}

/** Asks the browser for permission; resolves to whether notifications may be shown. */
export async function requestBrowserPermission(): Promise<boolean> {
  if (!browserNotificationsSupported()) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
}
