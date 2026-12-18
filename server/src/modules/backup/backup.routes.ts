import { Router, type Request, type RequestHandler } from 'express';
import {
  backupExportSchema,
  backupRestoreSchema,
  backupSettingsSchema,
  eraseAllSchema,
  idParamSchema,
} from '@sls/validation';
import { toLocalDate } from '@sls/shared';
import type { AppContext } from '../../context.ts';
import { getAuth } from '../../middleware/auth.ts';
import type { Services } from '../../services/index.ts';
import { AUDIT_ACTIONS } from '../../services/audit.service.ts';
import { verifyPassword } from '../../services/password.service.ts';
import { AppError } from '../../utils/errors.ts';
import { parseWith } from '../../utils/http.ts';
import { BACKUP_EXTENSION } from './backup-file.ts';

/** Exports and restores carry the whole database: the owner confirms with his password. */
async function confirmPassword(ctx: AppContext, req: Request, password: string): Promise<void> {
  const { user } = getAuth(req);
  const row = await ctx.prisma.user.findUnique({
    where: { id: user.id },
    select: { passwordHash: true },
  });
  if (!row || !(await verifyPassword(row.passwordHash, password))) {
    throw AppError.invalidField('password', 'That password is wrong.');
  }
}

function sendFile(res: Parameters<RequestHandler>[1], name: string, file: Buffer) {
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', String(file.length));
  res.end(file);
}

/** Mounted at /backup, owner only. */
export function createBackupRouter(
  ctx: AppContext,
  services: Services,
  authLimiter: RequestHandler,
): Router {
  const router = Router();
  const { backup, audit } = services;

  router.get('/', async (_req, res) => {
    res.json(await backup.overview());
  });

  router.patch('/settings', async (req, res) => {
    const patch = parseWith(backupSettingsSchema, req.body);
    await backup.updateSettings({
      autoEnabled: patch.autoEnabled,
      includeSensitive: patch.includeSensitive,
    });
    await audit.record({
      action: AUDIT_ACTIONS.backupSettingsChanged,
      userId: getAuth(req).user.id,
      req,
      metadata: {
        ...(patch.autoEnabled !== undefined ? { autoEnabled: patch.autoEnabled } : {}),
        ...(patch.includeSensitive !== undefined
          ? { includeSensitive: patch.includeSensitive }
          : {}),
      },
    });
    res.json(await backup.overview());
  });

  /** A passphrase-encrypted file of everything, downloaded now. */
  router.post('/export', authLimiter, async (req, res) => {
    const input = parseWith(backupExportSchema, req.body);
    await confirmPassword(ctx, req, input.password);
    const file = await backup.create('MANUAL', input.includeSensitive, {
      passphrase: input.passphrase,
    });
    await audit.record({
      action: AUDIT_ACTIONS.backupExported,
      userId: getAuth(req).user.id,
      req,
      metadata: { includesSensitive: input.includeSensitive, sizeBytes: file.length },
    });
    const now = new Date();
    const stamp = `${toLocalDate(now, ctx.config.timezone)}-${now.getTime().toString(36)}`;
    sendFile(res, `sls-backup-${stamp}${BACKUP_EXTENSION}`, file);
  });

  /**
   * Checks a backup (dryRun, the default) or restores it. A restore needs the password and the
   * typed confirmation, replaces the data in one checked transaction, and signs everyone out.
   */
  router.post('/restore', authLimiter, async (req, res) => {
    const input = parseWith(backupRestoreSchema, req.body);
    await confirmPassword(ctx, req, input.password);
    let file: Buffer;
    if (input.storedId) {
      file = (await backup.readStored(input.storedId)).file;
    } else {
      file = Buffer.from(input.file!, 'base64');
      if (file.length === 0) throw AppError.invalidField('file', 'The file is empty.');
    }
    const header = backup.headerOf(file);
    let source: { passphrase: string } | { serverKey: Buffer };
    if (header.key.mode === 'server') {
      const key = ctx.config.backup.key;
      if (!key) throw AppError.conflict('Automatic backups need BACKUP_KEY on this server.');
      source = { serverKey: key };
    } else {
      if (!input.passphrase)
        throw AppError.invalidField('passphrase', 'Enter the passphrase the backup was made with.');
      source = { passphrase: input.passphrase };
    }
    if (input.dryRun) {
      const { preview } = await backup.preview(file, source);
      res.json({ preview });
      return;
    }
    const { rows } = await backup.restore(file, source, getAuth(req).user.id);
    // Every session ended in the restore, this one too.
    res.clearCookie(ctx.config.cookies.sessionName, { path: '/' });
    res.json({ restored: true, rows });
  });

  /** Deletes all data: the installation returns to first-run setup. */
  router.post('/erase', authLimiter, async (req, res) => {
    const input = parseWith(eraseAllSchema, req.body);
    await confirmPassword(ctx, req, input.password);
    const result = await backup.eraseAll({ deleteServerBackups: input.deleteServerBackups });
    res.clearCookie(ctx.config.cookies.sessionName, { path: '/' });
    res.json({ erased: true, ...result });
  });

  router.get('/files/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const { record, file } = await backup.readStored(id);
    await audit.record({
      action: AUDIT_ACTIONS.backupDownloaded,
      userId: getAuth(req).user.id,
      req,
      metadata: { kind: record.kind, date: record.date },
    });
    sendFile(res, record.fileName, file);
  });

  router.post('/files/:id/verify', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({ file: await backup.verifyStored(id) });
  });

  return router;
}
