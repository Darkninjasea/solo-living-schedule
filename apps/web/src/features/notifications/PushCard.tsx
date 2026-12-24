import { useEffect, useState } from 'react';
import { BellRing, Loader2, Smartphone } from 'lucide-react';
import { Button, toast } from '@sls/ui';
import { errorMessage } from '../../services/api';
import { pushApi } from '../../services/endpoints';
import { currentSubscription, pushSupport, turnOffPush, turnOnPush } from './push';

type State = 'loading' | 'off' | 'on' | 'blocked';

/** Turns alerts on for this phone or computer, and proves that they work. */
export function PushCard() {
  const support = pushSupport();
  const [state, setState] = useState<State>('loading');
  const [busy, setBusy] = useState<'switch' | 'test' | null>(null);

  useEffect(() => {
    if (support !== 'yes') return;
    let alive = true;
    void currentSubscription()
      .catch(() => null)
      .then((s) => {
        if (alive) setState(Notification.permission === 'denied' ? 'blocked' : s ? 'on' : 'off');
      });
    return () => {
      alive = false;
    };
  }, [support]);

  if (support === 'no') return null;

  const run = async (kind: 'switch' | 'test', work: () => Promise<void>) => {
    setBusy(kind);
    try {
      await work();
    } catch (error) {
      toast.error("That didn't work", { description: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };
  const turnOn = () =>
    run('switch', async () => {
      const result = await turnOnPush();
      setState(result);
      if (result === 'on') toast.success('Alerts are on for this device');
    });
  const turnOff = () =>
    run('switch', async () => {
      await turnOffPush();
      setState('off');
      toast.success('Alerts are off for this device');
    });
  const sendTest = () =>
    run('test', async () => {
      const subscription = await currentSubscription();
      const { result } = subscription
        ? await pushApi.test(subscription.endpoint)
        : { result: 'gone' as const };
      if (result === 'sent') toast.success('Test sent. It should appear in a few seconds.');
      else if (result === 'gone') {
        setState('off');
        toast.error('This device is no longer connected', { description: 'Turn alerts on again.' });
      } else toast.error("The test couldn't be sent", { description: 'Try again in a minute.' });
    });

  return (
    <section aria-labelledby="push-title" className="glass-spot rounded-panel p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-control bg-primary/10 text-primary">
          <Smartphone aria-hidden className="size-5" />
        </span>
        <div className="min-w-0 flex-1 basis-64">
          <h2 id="push-title" className="font-display text-lg font-semibold tracking-[-0.01em]">
            Alerts on this device
          </h2>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            {support === 'install'
              ? 'On iPhone and iPad, first add the app to your Home Screen: tap Share, then "Add to Home Screen". Open it from there and come back to this page.'
              : state === 'on'
                ? 'On. Reminders reach this device even when the app is closed, until you sign out.'
                : state === 'blocked'
                  ? "Blocked. Allow notifications for this site in your browser's settings, then reload this page."
                  : 'Get your reminders on this phone or computer even when the app is closed.'}
          </p>
        </div>
        {support === 'yes' && state === 'off' && (
          <Button onClick={turnOn} disabled={busy !== null}>
            {busy ? <Loader2 aria-hidden className="animate-spin" /> : <BellRing aria-hidden />}
            Turn on alerts
          </Button>
        )}
        {support === 'yes' && state === 'on' && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={sendTest} disabled={busy !== null}>
              {busy === 'test' && <Loader2 aria-hidden className="animate-spin" />}
              Send a test
            </Button>
            <Button variant="outline" onClick={turnOff} disabled={busy !== null}>
              Turn off
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
