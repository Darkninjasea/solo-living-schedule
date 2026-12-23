import { lazy, type ComponentType } from 'react';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A part of a page as its own download. A dropped connection is common on a phone and React
 * remembers a failed load for good, so one quiet second attempt comes first.
 */
export function lazyPart<P extends object>(
  load: () => Promise<Record<string, unknown>>,
  name: string,
) {
  return lazy(async () => {
    const module = await load().catch(async () => {
      await wait(800);
      return load();
    });
    return { default: module[name] as ComponentType<P> };
  });
}
