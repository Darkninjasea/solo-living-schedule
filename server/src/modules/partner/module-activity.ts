import type { RequestHandler } from 'express';
import type { Services } from '../../services/index.ts';
import { AUDIT_ACTIONS } from '../../services/audit.service.ts';
import { partnerModuleArea } from './access.ts';

/** Changes worth naming in the activity feed, by path. */
const NAMED: Array<{ re: RegExp; done: string; entityType?: string }> = [
  { re: /^\/household\/chores\/([^/]+)\/done$/, done: 'chore', entityType: 'chore' },
  { re: /^\/groceries\/lists\/([^/]+)\/complete$/, done: 'shopping', entityType: 'shopping_list' },
  { re: /^\/meal-plans\/[^/]+\/eaten$/, done: 'meal' },
];

/**
 * V2: when a partner changes something in one of the owner's shared modules (meals, groceries,
 * chores, habits, sleep, bills…), record it for the activity feed and tell open pages to refresh.
 * Mounted after partnerGate, so only changes the partner was allowed to make get here.
 */
export function moduleActivity(services: Services): RequestHandler {
  return (req, res, next) => {
    const access = req.access;
    if (!access || access.role !== 'PARTNER' || req.method === 'GET' || req.method === 'HEAD') {
      return next();
    }
    const area = partnerModuleArea(req.path);
    if (!area) return next();
    const path = req.path;
    res.on('finish', () => {
      if (res.statusCode >= 400) return;
      const named = NAMED.map((n) => ({ n, m: n.re.exec(path) })).find((x) => x.m);
      void services.audit.record({
        action: AUDIT_ACTIONS.partnerModuleChanged,
        userId: access.actorId,
        req,
        entityType: named?.n.entityType ?? area,
        ...(named?.n.entityType && named.m?.[1] ? { entityId: named.m[1] } : {}),
        metadata: { area, method: req.method, ...(named ? { done: named.n.done } : {}) },
      });
      services.live.publish(access.workspaceId, { topic: 'workspace', actorId: access.actorId });
    });
    next();
  };
}
