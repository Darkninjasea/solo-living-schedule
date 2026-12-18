import { AsyncLocalStorage } from 'node:async_hooks';
import type { RequestHandler } from 'express';

/**
 * The person making the current request (the owner or the partner). Services read it to record
 * who created or last changed a record, without every call passing it along. Background jobs run
 * outside a request and fall back to the record's owner.
 */
const storage = new AsyncLocalStorage<string>();

export const actorContext: RequestHandler = (req, _res, next) => {
  if (!req.access) return next();
  storage.run(req.access.actorId, next);
};

export function currentActor(fallback: string): string {
  return storage.getStore() ?? fallback;
}

export function runAsActor<T>(actorId: string, fn: () => T): T {
  return storage.run(actorId, fn);
}
