import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCcw, TriangleAlert } from 'lucide-react';
import { Button } from '@sls/ui';
import { isStaleChunkError, reloadForUpdateOnce } from './stale-chunks';

interface Props {
  children: ReactNode;
  /** Changing it (the page address) clears the error, so moving on works. */
  resetKey?: string;
  /** "page" keeps the menus around it; "app" is the last resort for the whole screen. */
  scope?: 'page' | 'app';
}
interface State {
  error: Error | null;
  key?: string;
}

/**
 * V2 Phase 6: a fault on one page shows a message on that page instead of blanking the app.
 * The menus stay usable; "Try again" redraws the page and moving to another page clears it.
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    if (props.resetKey !== state.key) return { error: null, key: props.resetKey };
    return null;
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    if (isStaleChunkError(error) && reloadForUpdateOnce()) return;
    console.error('A page failed to show', error, info.componentStack);
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const stale = isStaleChunkError(error);
    return (
      <div
        role="alert"
        className={
          this.props.scope === 'app'
            ? 'grid min-h-dvh place-items-center p-6'
            : 'glass flex flex-col items-start gap-3 rounded-panel p-6'
        }
      >
        <div className="flex max-w-lg flex-col items-start gap-3">
          <span className="grid size-10 place-items-center rounded-[11px] bg-warning/15 text-warning">
            <TriangleAlert aria-hidden className="size-5" />
          </span>
          <h1 className="font-display text-xl font-semibold tracking-[-0.015em]">
            {stale ? 'The app was updated' : 'This page couldn’t be shown'}
          </h1>
          <p className="text-sm text-muted-foreground">
            {stale
              ? 'Reload to get the new version. Nothing you saved is lost.'
              : 'Something went wrong while drawing it. Your records are safe: try again, or go to another page.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => (stale ? window.location.reload() : this.setState({ error: null }))}
            >
              <RotateCcw aria-hidden />
              {stale ? 'Reload' : 'Try again'}
            </Button>
            <Button variant="outline" onClick={() => window.location.assign('/')}>
              Go to the start page
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
