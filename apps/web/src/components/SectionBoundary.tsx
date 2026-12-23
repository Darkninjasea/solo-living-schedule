import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@sls/ui';
import { isStaleChunkError, reloadForUpdateOnce } from './stale-chunks';

/** One section failing leaves the rest of the page working, with a way to try it again. */
export class SectionBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    if (isStaleChunkError(error) && reloadForUpdateOnce()) return;
    console.error('A section failed to show', error, info.componentStack);
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const download = isStaleChunkError(error);
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className="text-sm text-muted-foreground">
          {download
            ? "This part couldn't be downloaded. Check your connection."
            : "This part couldn't be shown. Your records are safe."}
        </p>
        <Button
          size="sm"
          variant="outline"
          onClick={() => (download ? window.location.reload() : this.setState({ error: null }))}
        >
          <RotateCcw aria-hidden />
          Try again
        </Button>
      </div>
    );
  }
}
