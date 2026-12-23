import { Skeleton } from '@sls/ui';

const MONEY = ['/finance', '/budget', '/bills', '/savings', '/shared-expenses', '/reports'];

/** Title, line of context and main action, where the page will put them. */
function Heading() {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex items-center gap-4">
        <Skeleton className="size-12 rounded-[14px]" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-9 w-52" />
          <Skeleton className="h-4 w-72 max-w-[60vw]" />
        </div>
      </div>
      <Skeleton className="h-10 w-32" />
    </div>
  );
}

const times = (n: number, className: string) =>
  Array.from({ length: n }, (_, i) => <Skeleton key={i} className={className} />);

/**
 * What a page looks like while its code or first data loads: the shape of that kind of page, so
 * nothing jumps when it arrives. It waits 150ms before showing (the `skeleton` utility).
 */
export function PageSkeleton({ path }: { path: string }) {
  if (path === '/') {
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        <Heading />
        <Skeleton className="h-[21rem] rounded-shell" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {times(4, 'h-72 sm:col-span-2')}
        </div>
      </div>
    );
  }
  if (path.startsWith('/schedule')) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        <Heading />
        <div className="flex justify-between gap-4">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-8 w-56" />
        </div>
        <Skeleton className="h-[70dvh] rounded-shell" />
      </div>
    );
  }
  if (MONEY.some((p) => path.startsWith(p))) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        <Heading />
        <div className="grid gap-4 sm:grid-cols-3">{times(3, 'h-28')}</div>
        <div className="grid gap-4 lg:grid-cols-2">{times(2, 'h-64')}</div>
        <Skeleton className="h-72" />
      </div>
    );
  }
  if (path.startsWith('/settings') || path.startsWith('/backup')) {
    return (
      <div className="flex max-w-3xl flex-col gap-6" aria-busy="true">
        <Heading />
        {times(4, 'h-52 rounded-shell')}
      </div>
    );
  }
  return (
    <div className="flex max-w-4xl flex-col gap-6" aria-busy="true">
      <Heading />
      <Skeleton className="h-16" />
      <div className="flex flex-col gap-px overflow-hidden rounded-panel">
        {times(6, 'h-16 rounded-none')}
      </div>
    </div>
  );
}
