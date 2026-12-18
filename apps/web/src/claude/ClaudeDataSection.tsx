import { useEffect, useState } from 'react';
import { Download, ExternalLink } from 'lucide-react';
import { Button, toast } from '@sls/ui';
import { waitForClaude } from '../local/backend';

interface InstallApi {
  state(): Promise<string>;
  request(): Promise<unknown>;
  open?: () => Promise<unknown>;
}

/** Where the Claude edition keeps data, and the desktop install when Claude offers it. */
export function ClaudeDataSection() {
  const [install, setInstall] = useState<{ api: InstallApi; state: string } | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const runtime = await waitForClaude(5_000);
        const desktop = (await runtime?.use('desktop')) as { install?: InstallApi } | null;
        const api = desktop?.install;
        if (!api) return;
        const state = await api.state();
        if (alive) setInstall({ api, state });
      } catch {
        // No desktop install in this view.
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const request = async () => {
    if (!install) return;
    try {
      await install.api.request();
      setInstall({ ...install, state: await install.api.state() });
    } catch {
      toast.error("The desktop app couldn't be installed from here.");
    }
  };

  return (
    <div className="flex max-w-prose flex-col gap-4 text-[0.9375rem] leading-relaxed">
      <p>
        Your schedule, tasks, routines and notifications are saved privately in your Claude account.
        Nobody else who opens this app can see them, and they stay in step on every device where you
        open it in Claude.
      </p>
      <p className="text-muted-foreground">
        Reminders are checked while the app is open. When you open it again, anything that came due
        in the last 24 hours and hasn't finished yet shows up in Notifications.
      </p>
      {install?.state === 'available' && (
        <div>
          <Button onClick={request}>
            <Download aria-hidden />
            Install as a desktop app
          </Button>
        </div>
      )}
      {install?.state === 'installed' && install.api.open && (
        <div>
          <Button variant="secondary" onClick={() => void install.api.open?.()}>
            <ExternalLink aria-hidden />
            Open the desktop app
          </Button>
        </div>
      )}
    </div>
  );
}
