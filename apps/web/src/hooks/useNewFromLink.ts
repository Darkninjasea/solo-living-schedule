import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';

/**
 * Opens a page's own form when it is reached with `?new=<kind>` (quick create, search), or a
 * record with `?open=<id>`, then clears that part of the address so Back and reload don't open
 * it again.
 */
export function useNewFromLink(
  open: (kind: string) => void,
  options: { ready?: boolean; param?: 'new' | 'open' } = {},
): void {
  const { ready = true, param = 'new' } = options;
  const [params, setParams] = useSearchParams();
  const kind = params.get(param);
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  useEffect(() => {
    if (!kind || !ready) return;
    openRef.current(kind);
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.delete(param);
        return next;
      },
      { replace: true },
    );
  }, [kind, ready, param, setParams]);
}
