import { ServerCrash } from 'lucide-react';
import { Button, Spinner } from '@sls/ui';
import { BrandGlyph } from './BrandMark';

export function FullScreenLoader() {
  return (
    // Same size and place as the logo in index.html, so the first screen does not jump.
    <div
      className="grid min-h-dvh place-content-center place-items-center gap-5 text-muted-foreground"
      aria-busy="true"
    >
      <BrandGlyph className="size-20 drop-shadow-[0_0_32px_rgb(0_229_255/0.35)]" />
      <Spinner label="Loading your workspace" />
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
          Wait a minute and try again. If you look after this server, check that it and its database
          are running.
        </p>
        <Button onClick={onRetry}>Try again</Button>
      </div>
    </main>
  );
}
