import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { pushApi } from '../../services/endpoints';
import { IS_CLAUDE } from '../../services/platform';

/**
 * Alerts that arrive while the app is closed (Web Push). The browser gives this device an address
 * at its maker's push service; the server sends reminders there, encrypted for this device.
 */

/** `install`: an iPhone or iPad allows alerts only from the Home Screen. */
export type PushSupport = 'yes' | 'no' | 'install';

export function pushSupport(): PushSupport {
  // The desktop app shows Windows notifications itself; the in-page editions have no server.
  if (IS_CLAUDE || window.slsDesktop) return 'no';
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) {
    return 'yes';
  }
  const ios =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios ? 'install' : 'no';
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

const sameKey = (current: ArrayBuffer | null | undefined, wanted: Uint8Array) => {
  if (!current) return false;
  const bytes = new Uint8Array(current);
  return bytes.length === wanted.length && bytes.every((b, i) => b === wanted[i]);
};

async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  return navigator.serviceWorker.getRegistration('/');
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'yes' || Notification.permission !== 'granted') return null;
  return (await (await registration())?.pushManager.getSubscription()) ?? null;
}

const forServer = (s: PushSubscription) => {
  const { endpoint, keys } = s.toJSON();
  return { endpoint, keys: { p256dh: keys?.p256dh, auth: keys?.auth } };
};

/** Asks permission (from a tap), then tells the server where this device can be reached. */
export async function turnOnPush(): Promise<'on' | 'blocked'> {
  if ((await Notification.requestPermission()) !== 'granted') return 'blocked';
  const { publicKey } = await pushApi.get();
  const wanted = keyBytes(publicKey);
  const worker = (await registration()) ?? (await navigator.serviceWorker.register('/sw.js'));
  await navigator.serviceWorker.ready;
  let subscription = await worker.pushManager.getSubscription();
  if (subscription && !sameKey(subscription.options.applicationServerKey, wanted)) {
    // Made for an older identity of this server: it would never arrive.
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await worker.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: wanted,
  });
  await pushApi.subscribe(forServer(subscription));
  return 'on';
}

export async function turnOffPush(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await pushApi.unsubscribe(subscription.endpoint);
  await subscription.unsubscribe();
}

/**
 * While signed in: ties this device's alerts to the present sign-in each time the app opens
 * (they stop with the old one), and opens the right page when an alert is tapped.
 */
export function usePushUpkeep() {
  const navigate = useNavigate();
  useEffect(() => {
    if (pushSupport() !== 'yes') return;
    void currentSubscription()
      .then((s) => (s ? turnOnPush() : undefined))
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; path?: string } | null;
      if (data?.type === 'sls-open' && data.path?.startsWith('/')) navigate(data.path);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [navigate]);
}
