import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, startOfLocalDay, todayLocal } from '@sls/shared';
import {
  decryptBackup,
  encryptBackup,
  readHeader,
} from '../../server/src/modules/backup/backup-file.ts';
import {
  ApiClient,
  createHarness,
  OWNER,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

const PASSPHRASE = 'correct horse battery staple';
const PASSWORD = OWNER.password;

/** POST that returns the raw bytes of a download. */
async function download(
  client: ApiClient,
  path: string,
  body: unknown,
): Promise<{ status: number; file: Buffer; body: unknown }> {
  const token = client.csrfToken ?? (await client.refreshCsrf());
  const res = await client.agent
    .post(`/api/v1${path}`)
    .set('x-csrf-token', token)
    .send(body as object)
    .buffer(true)
    .parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
  const file = res.body as Buffer;
  let json: unknown = null;
  if (res.status !== 200) json = JSON.parse(file.toString('utf8'));
  return { status: res.status, file, body: json };
}

describe('Backup and restore', () => {
  let h: TestHarness;
  let owner: ApiClient;
  let dir: string;
  const today = todayLocal();

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'sls-backups-'));
    h = createHarness({ BACKUP_DIR: dir, BACKUP_KEEP_DAILY: '3', BACKUP_KEEP_WEEKLY: '2' });
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    rmSync(dir, { recursive: true, force: true });
    owner = new ApiClient(h.app);
    await setupOwner(owner);
  });
  afterAll(async () => {
    rmSync(dir, { recursive: true, force: true });
    await h.close();
  });

  const exportFile = (body: Record<string, unknown> = {}) =>
    download(owner, '/backup/export', { passphrase: PASSPHRASE, password: PASSWORD, ...body });
  const restore = (file: Buffer, body: Record<string, unknown> = {}) =>
    owner.post('/backup/restore', {
      file: file.toString('base64'),
      passphrase: PASSPHRASE,
      password: PASSWORD,
      ...body,
    });

  it('downloads an encrypted backup, with health and sleep records only by consent', async () => {
    await owner.post('/tasks', { title: 'Pay rent' });
    await owner.post('/sleep/logs', {
      date: today,
      bedtime: '23:30',
      wakeTime: '07:00',
      notes: 'Woke up once',
    });

    expect((await exportFile({ password: 'wrong password' })).status).toBe(400);
    expect((await exportFile({ passphrase: 'short' })).status).toBe(400);
    expect((await exportFile({ includeSensitive: true })).status).toBe(400); // no consent ticked

    const plain = await exportFile();
    expect(plain.status).toBe(200);
    expect(plain.file.subarray(0, 11).toString()).toBe('SLSBACKUP1\n');
    // Nothing readable inside: the task title only appears after decrypting.
    expect(plain.file.includes(Buffer.from('Pay rent'))).toBe(false);
    const { header, payload } = await decryptBackup(plain.file, { passphrase: PASSPHRASE });
    expect(header).toMatchObject({
      origin: 'MANUAL',
      includesSensitive: false,
      key: { mode: 'passphrase', kdf: 'scrypt' },
    });
    expect(Object.keys(payload.tables)).toContain('tasks');
    expect(Object.keys(payload.tables).filter((t) => /^(sleep_|health_)/.test(t))).toEqual([]);
    expect(Object.keys(payload.tables)).not.toContain('sessions');

    const full = await exportFile({ includeSensitive: true, sensitiveConsent: true });
    const opened = await decryptBackup(full.file, { passphrase: PASSPHRASE });
    expect(opened.header.includesSensitive).toBe(true);
    expect(opened.payload.manifest.tables['sleep_logs']).toBe(1);

    const log = (await owner.get('/audit-logs')).body.items as Array<{
      action: string;
      metadata: Record<string, unknown>;
    }>;
    expect(
      log.filter((e) => e.action === 'backup.exported').map((e) => e.metadata.includesSensitive),
    ).toEqual([true, false]);
  });

  it('refuses wrong passphrases and changed files', async () => {
    const { file } = await exportFile();
    await expect(decryptBackup(file, { passphrase: 'not the passphrase at all' })).rejects.toThrow(
      /passphrase is wrong/,
    );
    const flipped = Buffer.from(file);
    flipped[flipped.length - 40]! ^= 0x01;
    await expect(decryptBackup(flipped, { passphrase: PASSPHRASE })).rejects.toThrow(
      /changed or damaged/,
    );
    // The header is authenticated too: claiming health records are inside breaks the file.
    const { headerLine } = readHeader(file);
    const forged = Buffer.from(
      file.toString('latin1').replace('"includesSensitive":false', '"includesSensitive":true '),
      'latin1',
    );
    expect(forged.length).toBe(file.length);
    expect(headerLine.length).toBeGreaterThan(0);
    await expect(decryptBackup(forged, { passphrase: PASSPHRASE })).rejects.toThrow(
      /changed or damaged/,
    );
    expect((await restore(file, { passphrase: 'not the passphrase at all' })).status).toBe(400);
    expect((await restore(Buffer.from('hello'))).body.error.message).toMatch(
      /not a SOLO LIVING SCHEDULE backup/,
    );
  });

  it('previews, then restores everything in one step after the typed confirmation', async () => {
    const keep = (await owner.post('/tasks', { title: 'Keep me' })).body.task;
    await owner.post('/finance/transactions', {
      type: 'EXPENSE',
      amount: '1250.50',
      category: 'food',
      date: today,
      description: 'Groceries',
    });
    await owner.post('/sleep/logs', { date: today, bedtime: '23:30', wakeTime: '07:00' });
    const { file } = await exportFile();

    // Things change after the backup.
    await owner.delete(`/tasks/${keep.id}`);
    await owner.post('/tasks', { title: 'Made later' });
    await owner.post('/sleep/logs', {
      date: addDays(today, -1),
      bedtime: '23:00',
      wakeTime: '06:30',
    });

    const dry = await restore(file);
    expect(dry.status).toBe(200);
    expect(dry.body.preview).toMatchObject({
      origin: 'MANUAL',
      schemaMatches: true,
      includesSensitive: false,
      keptSensitive: true,
    });
    const tasks = dry.body.preview.highlights.find((x: { table: string }) => x.table === 'tasks');
    expect(tasks).toMatchObject({ now: 1, inBackup: 1, label: 'Tasks' });
    expect((await owner.get('/tasks')).body.items.map((t: { title: string }) => t.title)).toEqual([
      'Made later',
    ]);

    expect((await restore(file, { dryRun: false })).status).toBe(400); // no confirmation
    expect(
      (await restore(file, { dryRun: false, confirm: 'REPLACE', password: 'wrong' })).status,
    ).toBe(400);
    const done = await restore(file, { dryRun: false, confirm: 'REPLACE' });
    expect(done.status).toBe(200);
    expect(done.body.restored).toBe(true);

    // Everyone is signed out; signing in again shows the data as it was.
    expect((await owner.get('/auth/me')).status).toBe(401);
    const again = new ApiClient(h.app);
    expect(
      (await again.post('/auth/login', { email: OWNER.email, password: PASSWORD })).status,
    ).toBe(200);
    expect((await again.get('/tasks')).body.items.map((t: { title: string }) => t.title)).toEqual([
      'Keep me',
    ]);
    const money = (await again.get('/finance/transactions')).body.items;
    expect(money).toEqual([
      expect.objectContaining({ amount: '1250.50', description: 'Groceries' }),
    ]);
    // Sleep logs weren't in the backup: both stay as they are.
    expect(
      (await again.get(`/sleep/logs?from=${addDays(today, -7)}&to=${today}`)).body.items,
    ).toHaveLength(2);
    const audit = (await again.get('/audit-logs')).body.items as Array<{ action: string }>;
    // The restored history, then the restore itself, then this sign-in.
    expect(audit.slice(0, 2).map((e) => e.action)).toEqual([
      'auth.login.success',
      'backup.restored',
    ]);
  });

  it('refuses a backup made for another database structure or another health key', async () => {
    await owner.post('/sleep/logs', {
      date: today,
      bedtime: '23:30',
      wakeTime: '07:00',
      notes: 'Noisy street',
    });
    const { file } = await exportFile({ includeSensitive: true, sensitiveConsent: true });

    await h.prisma.$executeRawUnsafe('ALTER TABLE `tasks` ADD COLUMN `zz_backup_test` INT NULL');
    try {
      const dry = await restore(file);
      expect(dry.body.preview.schemaMatches).toBe(false);
      const res = await restore(file, { dryRun: false, confirm: 'REPLACE' });
      expect(res.status).toBe(409);
      expect(res.body.error.message).toMatch(/different version of the database/);
    } finally {
      await h.prisma.$executeRawUnsafe('ALTER TABLE `tasks` DROP COLUMN `zz_backup_test`');
    }

    // A hand-made file with the right fingerprint but a column the table doesn't have.
    const { header, payload } = await decryptBackup(file, { passphrase: PASSPHRASE });
    const tasks = payload.tables.tasks!;
    const forged = await encryptBackup(
      {
        createdAt: new Date().toISOString(),
        origin: header.origin,
        includesSensitive: header.includesSensitive,
        schema: header.schema,
      },
      {
        ...payload.tables,
        tasks: { ...tasks, columns: tasks.columns.map((c, i) => (i === 0 ? 'id`, `nope' : c)) },
      },
      { passphrase: PASSPHRASE },
    );
    const forgedDry = await restore(forged);
    expect(forgedDry.body.preview.schemaMatches).toBe(false);
    expect((await restore(forged, { dryRun: false, confirm: 'REPLACE' })).status).toBe(409);

    const other = createHarness({
      BACKUP_DIR: dir,
      HEALTH_DATA_KEY: Buffer.alloc(32, 7).toString('base64'),
    });
    try {
      const client = new ApiClient(other.app);
      await client.post('/auth/login', { email: OWNER.email, password: PASSWORD });
      const res = await client.post('/backup/restore', {
        file: file.toString('base64'),
        passphrase: PASSPHRASE,
        password: PASSWORD,
        dryRun: false,
        confirm: 'REPLACE',
      });
      expect(res.status).toBe(409);
      expect(res.body.error.message).toMatch(/different HEALTH_DATA_KEY/);
    } finally {
      await other.close();
    }
    // Nothing changed.
    expect((await owner.get('/auth/me')).status).toBe(200);
  });

  it('makes daily and weekly backups automatically, checks them, and keeps only the newest', async () => {
    await owner.post('/tasks', { title: 'Automatic' });
    await owner.post('/sleep/logs', { date: today, bedtime: '23:30', wakeTime: '07:00' });
    // Find the next Sunday (the default weekly day).
    let sunday = today;
    while (new Date(`${sunday}T00:00:00Z`).getUTCDay() !== 0) sunday = addDays(sunday, 1);
    const at3am = (date: string) => new Date(startOfLocalDay(date).getTime() + 3 * 3_600_000);

    // Before the backup hour (2 AM) nothing happens.
    expect(
      await h.services.backup.runDue(new Date(startOfLocalDay(sunday).getTime() + 3_600_000)),
    ).toEqual({ made: 0, failed: 0 });

    // Without consent the weekly backup has no health or sleep records.
    expect(await h.services.backup.runDue(at3am(sunday))).toEqual({ made: 2, failed: 0 });
    expect(await h.services.backup.runDue(at3am(sunday))).toEqual({ made: 0, failed: 0 });
    let overview = (await owner.get('/backup')).body;
    expect(overview.automatic).toMatchObject({
      available: true,
      enabled: true,
      includeSensitive: false,
    });
    expect(
      overview.files.map((f: { kind: string; status: string; includesSensitive: boolean }) => [
        f.kind,
        f.status,
        f.includesSensitive,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ['DAILY', 'VERIFIED', false],
        ['WEEKLY', 'VERIFIED', false],
      ]),
    );

    // With consent, the next weekly backup includes them.
    expect((await owner.patch('/backup/settings', { includeSensitive: true })).status).toBe(400);
    const consent = await owner.patch('/backup/settings', {
      includeSensitive: true,
      sensitiveConsent: true,
    });
    expect(consent.body.automatic.sensitiveConsentAt).not.toBeNull();
    for (let d = 1; d <= 7; d++) await h.services.backup.runDue(at3am(addDays(sunday, d)));
    overview = (await owner.get('/backup')).body;
    const files = overview.files as Array<{
      id: string;
      kind: string;
      date: string;
      includesSensitive: boolean;
    }>;
    expect(files.filter((f) => f.kind === 'DAILY')).toHaveLength(3); // BACKUP_KEEP_DAILY
    expect(
      files.filter((f) => f.kind === 'WEEKLY').map((f) => [f.date, f.includesSensitive]),
    ).toEqual([
      [addDays(sunday, 7), true],
      [sunday, false],
    ]);
    expect(readdirSync(dir).sort()).toHaveLength(5);

    // A stored backup can be downloaded, checked again and previewed for restore.
    const weekly = files.find((f) => f.kind === 'WEEKLY' && f.includesSensitive)!;
    const dl = await owner.agent
      .get(`/api/v1/backup/files/${weekly.id}`)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(readHeader(dl.body as Buffer).header).toMatchObject({
      origin: 'WEEKLY',
      key: { mode: 'server' },
    });
    expect((await owner.post(`/backup/files/${weekly.id}/verify`, {})).body.file.status).toBe(
      'VERIFIED',
    );
    const dry = await owner.post('/backup/restore', { storedId: weekly.id, password: PASSWORD });
    expect(dry.body.preview).toMatchObject({
      origin: 'WEEKLY',
      includesSensitive: true,
      schemaMatches: true,
    });
    // A server backup can't be opened with a passphrase on another machine.
    await expect(decryptBackup(dl.body as Buffer, { passphrase: PASSPHRASE })).rejects.toThrow(
      /server that made it/,
    );
  });

  it('erases everything on request, back to first-run setup', async () => {
    await owner.post('/tasks', { title: 'Soon gone' });
    await h.services.backup.runDue(new Date(Date.now() + 0));
    expect(
      (await owner.post('/backup/erase', { password: PASSWORD, confirm: 'delete everything' }))
        .status,
    ).toBe(400);
    expect(
      (await owner.post('/backup/erase', { password: 'wrong', confirm: 'DELETE EVERYTHING' }))
        .status,
    ).toBe(400);
    const res = await owner.post('/backup/erase', {
      password: PASSWORD,
      confirm: 'DELETE EVERYTHING',
      deleteServerBackups: true,
    });
    expect(res.status).toBe(200);
    expect((await owner.get('/auth/me')).status).toBe(401);
    expect((await new ApiClient(h.app).get('/auth/setup-status')).body).toMatchObject({
      setupRequired: true,
    });
    expect(await h.prisma.task.count()).toBe(0);
    expect(await h.prisma.user.count()).toBe(0);
    expect(await h.prisma.backupRecord.count()).toBe(0);
  });
});
