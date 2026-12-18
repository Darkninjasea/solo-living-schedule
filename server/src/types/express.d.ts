import type { AccessContext } from '../modules/partner/access.ts';
import type { ResolvedSession } from '../services/session.service.ts';

declare global {
  namespace Express {
    interface Request {
      /** Present when the request carries a valid, unexpired session (owner or active partner). */
      auth?: ResolvedSession;
      /** The owner or partner role in the shared workspace, resolved per request. */
      access?: AccessContext;
      /** The person asked for their partner's workspace but isn't an active partner (any more). */
      workspaceUnavailable?: boolean;
    }
  }
}

export {};
