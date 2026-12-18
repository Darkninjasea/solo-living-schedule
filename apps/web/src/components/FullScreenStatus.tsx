import { ServerCrash } from 'lucide-react';
import { Button, Spinner } from '@sls/ui';
import { BrandGlyph } from './BrandMark';

export function FullScreenLoader() {
  return (
    <div className="grid min-h-dvh place-items-center" aria-busy="true">
      <div className="flex flex-col items-center gap-4 text-muted-foreground">
        <BrandGlyph className="size-16 drop-shadow-[0_0_28px_rgb(101_217_255/0.25)]" />
        <Spinner label="Loading your workspace" />
      </div>
    </div>
  );
}

export function ServerUnavailable({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="glass flex max-w-md flex-col items-start gap-4 rounded-shell p-8">
        <ServerCrash className="size-6 text-warning" aria-hidden />
        <h1 className="font-display text-xl font-semibold">The server isn't responding</h1>
        <p className="leading-relaxed text-muted-foreground">{message}</p>
        <p className="text-sm leading-relaxed text-muted-foreground">
          If you run SOLO LIVING SCHEDULE yourself, start it with{' '}
          <code className="text-foreground">npm run dev</code> and make sure MySQL is running.
        </p>
        <Button onClick={onRetry}>Try again</Button>
      </div>
    </main>
  );
}
