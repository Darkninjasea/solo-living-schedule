import type { RefObject } from 'react';
import { Button } from '@sls/ui';

/** Ends a batched list (useBatches): scrolling near it loads more, and so does the button. */
export function LoadMore({
  sentinel,
  remaining,
  onLoad,
}: {
  sentinel: RefObject<HTMLDivElement | null>;
  remaining: number;
  onLoad: () => void;
}) {
  if (remaining === 0) return null;
  return (
    <div ref={sentinel} className="mt-3 flex justify-center">
      <Button variant="outline" size="sm" onClick={onLoad}>
        Load more ({remaining} left)
      </Button>
    </div>
  );
}
