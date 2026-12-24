import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import mariadb, { type Connection } from 'mariadb';
import {
  addDays,
  toLocalDate,
  weekdayOf,
  type BackupFileDTO,
  type BackupOverviewDTO,
  type BackupPreviewDTO,
} from '@sls/shared';
import type { AppContext } from '../../context.ts';
import { parseDatabaseUrl } from '../../lib/prisma.ts';
import { Sealer } from '../../lib/sealed.ts';
import { AUDIT_ACTIONS, type AuditService } from '../../services/audit.service.ts';
import { AppError } from '../../utils/errors.ts';
import {
  BACKUP_EXTENSION,
  decryptBackup,
  encryptBackup,
  readHeader,
  type BackupHeader,
  type BackupOrigin,
  type BackupPayload,
  type KeySource,
  type TableDump,
} from './backup-file.ts';

/** Health, sleep and (V2) wellness records: only in a backup with the owner's consent. */
export const isSensitiveTable = (table: string) =>
  /^(health_|sleep_|wellness_|exercise_)/.test(table);

/**
 * Never inside a backup: Prisma's history, sign-in sessions (a restore signs everyone out), the
 * devices that get alerts (they belong to a sign-in), the
 * offline-queue keys, and the backup tables themselves, so a restore can't undo the consent or lose track of files.
 */
const NEVER_BACKED_UP = new Set([
  '_prisma_migrations',
  'sessions',
  'push_devices',
  'idempotency_keys',
  'backup_settings',
  'backup_records',
]);

const INSERT_BATCH = 500;

const TABLE_LABELS: Record<string, string> = {
  users: 'Accounts',
  schedules: 'Schedules',
  tasks: 'Tasks',
  transactions: 'Income and expenses',
  bills: 'Bills',
  savings_goals: 'Savings goals',
  recipes: 'Recipes',
  food_logs: 'Food log entries',
  inventory_items: 'Inventory items',
  habits: 'Habits',
  sleep_logs: 'Sleep logs',
  health_readings: 'Health readings',
  notifications: 'Notifications',
};

/**
 * Logical backups of the whole database (one owner per installation): every table, every row,
 * values exactly as MySQL stores them (dates and decimals as text), encrypted with AES-256-GCM.
 * Restores run in one transaction and are checked for broken links before they are committed.
 */
export class BackupService {
  /** True while a restore runs; other API requests get 503 meanwhile. */
  restoring = false;

  constructor(
    private readonly ctx: AppContext,
    private readonly audit: AuditService,
  ) {}

  private get config() {
    return this.ctx.config.backup;
  }

  private dir(): string {
    const d = this.config.dir;
    return isAbsolute(d) ? d : resolve(process.cwd(), d);
  }

  private async connect(): Promise<Connection> {
    const { connectionLimit: _limit, ...options } = parseDatabaseUrl(this.ctx.config.databaseUrl);
    return mariadb.createConnection({
      ...options,
      // Values exactly as stored: no Date objects (no time-zone shifts), JSON and DECIMAL as text.
      dateStrings: true,
      autoJsonMap: false,
      decimalAsNumber: false,
      bigIntAsNumber: false,
    });
  }

  private async withConnection<T>(fn: (conn: Connection) => Promise<T>): Promise<T> {
    const conn = await this.connect();
    try {
      return await fn(conn);
    } finally {
      await conn.end().catch(() => undefined);
    }
  }

  private async allTables(conn: Connection): Promise<string[]> {
    const rows = (await conn.query(
      "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME",
    )) as Array<{ name: string }>;
    return rows.map((r) => r.name);
  }

  private async backupTables(conn: Connection, includeSensitive: boolean): Promise<string[]> {
    return (await this.allTables(conn)).filter(
      (t) => !NEVER_BACKED_UP.has(t) && (includeSensitive || !isSensitiveTable(t)),
    );
  }

  /** SHA-256 over each table's columns and types, so a restore only goes into the same structure. */
  private async fingerprint(conn: Connection, tables: string[]): Promise<string> {
    if (tables.length === 0) return createHash('sha256').digest('hex');
    const rows = (await conn.query(
      `SELECT TABLE_NAME AS t, COLUMN_NAME AS c, COLUMN_TYPE AS ty, IS_NULLABLE AS n
         FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?)
        ORDER BY TABLE_NAME, ORDINAL_POSITION`,
      [tables],
    )) as Array<{ t: string; c: string; ty: string; n: string }>;
    return createHash('sha256')
      .update(rows.map((r) => `${r.t}.${r.c}:${r.ty}:${r.n}`).join('\n'))
      .digest('hex');
  }

  /**
   * Every table in the backup lists exactly its real columns, each row has one value per
   * column. Column names go into SQL as identifiers, so a hand-made file can't name others.
   */
  private async columnsMatch(conn: Connection, payload: BackupPayload): Promise<boolean> {
    const tables = Object.keys(payload.tables);
    if (tables.length === 0) return true;
    const rows = (await conn.query(
      `SELECT TABLE_NAME AS t, COLUMN_NAME AS c
         FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?)`,
      [tables],
    )) as Array<{ t: string; c: string }>;
    const real = new Map<string, Set<string>>();
    for (const r of rows) real.set(r.t, (real.get(r.t) ?? new Set()).add(r.c));
    return Object.entries(payload.tables).every(([table, dump]) => {
      const cols = real.get(table);
      if (!cols || !Array.isArray(dump.columns) || !Array.isArray(dump.rows)) return false;
      const listed = new Set(dump.columns);
      return (
        listed.size === dump.columns.length &&
        listed.size === cols.size &&
        dump.columns.every((c) => typeof c === 'string' && cols.has(c)) &&
        dump.rows.every((r) => Array.isArray(r) && r.length === dump.columns.length)
      );
    });
  }

  private async dump(conn: Connection, tables: string[]): Promise<Record<string, TableDump>> {
    const out: Record<string, TableDump> = {};
    for (const table of tables) {
      const result = (await conn.query({
        sql: `SELECT * FROM \`${table}\``,
        rowsAsArray: true,
      })) as unknown[][] & {
        meta: Array<{ name(): string }>;
      };
      out[table] = {
        columns: result.meta.map((m) => m.name()),
        rows: result.map((row) => row.map(plainValue)),
      };
    }
    return out;
  }

  /** Makes a backup file. Passphrase for downloads; the server key for automatic backups. */
  async create(
    origin: BackupOrigin,
    includeSensitive: boolean,
    source: KeySource,
  ): Promise<Buffer> {
    return this.withConnection(async (conn) => {
      const tables = await this.backupTables(conn, includeSensitive);
      // A consistent snapshot of every table at once.
      await conn.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      await conn.query('START TRANSACTION WITH CONSISTENT SNAPSHOT');
      try {
        const data = await this.dump(conn, tables);
        const schema = await this.fingerprint(conn, tables);
        return await encryptBackup(
          {
            createdAt: new Date().toISOString(),
            origin,
            includesSensitive: includeSensitive,
            schema,
          },
          data,
          source,
        );
      } finally {
        await conn.query('COMMIT');
      }
    });
  }

  /** Decrypts and compares with what is in the database now. Changes nothing. */
  async preview(
    file: Buffer,
    source: KeySource,
  ): Promise<{ preview: BackupPreviewDTO; header: BackupHeader; payload: BackupPayload }> {
    const { header, payload } = await decryptBackup(file, source);
    const preview = await this.withConnection(async (conn) => {
      const existing = new Set(await this.allTables(conn));
      const inBackup = Object.keys(payload.tables);
      const missing = inBackup.filter((t) => !existing.has(t) || NEVER_BACKED_UP.has(t));
      const schemaMatches =
        missing.length === 0 &&
        (await this.fingerprint(conn, inBackup)) === header.schema &&
        (await this.columnsMatch(conn, payload));
      const counts = new Map<string, number>();
      for (const t of inBackup.filter((x) => existing.has(x))) {
        const [row] = (await conn.query(`SELECT COUNT(*) AS n FROM \`${t}\``)) as Array<{
          n: bigint;
        }>;
        counts.set(t, Number(row!.n));
      }
      const keptSensitive: string[] = [];
      if (!header.includesSensitive) {
        for (const t of [...existing].filter(isSensitiveTable)) {
          const [row] = (await conn.query(`SELECT COUNT(*) AS n FROM \`${t}\``)) as Array<{
            n: bigint;
          }>;
          if (Number(row!.n) > 0) keptSensitive.push(t);
        }
      }
      return {
        createdAt: header.createdAt,
        origin: header.origin,
        includesSensitive: header.includesSensitive,
        schemaMatches,
        totalRows: Object.values(payload.manifest.tables).reduce((a, b) => a + b, 0),
        highlights: Object.entries(TABLE_LABELS)
          .filter(([t]) => t in payload.tables)
          .map(([t, label]) => ({
            table: t,
            label,
            now: counts.get(t) ?? 0,
            inBackup: payload.manifest.tables[t] ?? 0,
          })),
        keptSensitive: keptSensitive.length > 0,
      } satisfies BackupPreviewDTO;
    });
    return { preview, header, payload };
  }

  /**
   * Replaces the data in every table the backup holds, in one transaction. Health and sleep
   * records are left as they are when the backup doesn't include them. Every foreign key is checked
   * before committing; any broken link rolls everything back. All sessions end.
   */
  async restore(file: Buffer, source: KeySource, actorId: string): Promise<{ rows: number }> {
    if (this.restoring) throw AppError.conflict('A restore is already running.');
    const { header, payload, preview } = await this.preview(file, source);
    if (!preview.schemaMatches) {
      throw AppError.conflict(
        'This backup was made with a different version of the database. Restore it with the app version that made it.',
      );
    }
    this.checkHealthKey(payload);

    this.restoring = true;
    try {
      const rows = await this.withConnection(async (conn) => {
        await conn.beginTransaction();
        try {
          await conn.query('SET FOREIGN_KEY_CHECKS = 0');
          let total = 0;
          for (const [table, dump] of Object.entries(payload.tables)) {
            await conn.query(`DELETE FROM \`${table}\``);
            const cols = dump.columns.map((c) => `\`${c}\``).join(', ');
            const one = `(${dump.columns.map(() => '?').join(', ')})`;
            for (let i = 0; i < dump.rows.length; i += INSERT_BATCH) {
              const batch = dump.rows.slice(i, i + INSERT_BATCH);
              await conn.query(
                `INSERT INTO \`${table}\` (${cols}) VALUES ${batch.map(() => one).join(', ')}`,
                batch.flat().map(storedValue),
              );
              total += batch.length;
            }
          }
          await conn.query('SET FOREIGN_KEY_CHECKS = 1');
          await conn.query('DELETE FROM `push_devices`');
          await this.assertNoBrokenLinks(conn);
          await conn.query('DELETE FROM `sessions`');
          await conn.commit();
          return total;
        } catch (error) {
          await conn.rollback().catch(() => undefined);
          await conn.query('SET FOREIGN_KEY_CHECKS = 1').catch(() => undefined);
          throw error;
        }
      });
      const owner = await this.ctx.prisma.user.findFirst({
        where: { isOwner: true },
        select: { id: true },
      });
      await this.audit.record({
        action: AUDIT_ACTIONS.backupRestored,
        // The person who restored may not exist in the restored data.
        userId: owner?.id === actorId ? actorId : (owner?.id ?? null),
        metadata: {
          backupCreatedAt: header.createdAt,
          origin: header.origin,
          includesSensitive: header.includesSensitive,
          rows,
        },
      });
      return { rows };
    } finally {
      this.restoring = false;
    }
  }

  /**
   * Deletes every record in the app, the owner's account included, so the installation starts
   * again at first-run setup. Optionally deletes the automatic backups on the server too.
   */
  async eraseAll(options: { deleteServerBackups: boolean }): Promise<{ tables: number }> {
    if (this.restoring) throw AppError.conflict('A restore is running.');
    this.restoring = true;
    try {
      const tables = await this.withConnection(async (conn) => {
        const all = (await this.allTables(conn)).filter(
          (t) =>
            t !== '_prisma_migrations' &&
            (options.deleteServerBackups || (t !== 'backup_records' && t !== 'backup_settings')),
        );
        await conn.beginTransaction();
        try {
          await conn.query('SET FOREIGN_KEY_CHECKS = 0');
          for (const t of all) await conn.query(`DELETE FROM \`${t}\``);
          await conn.query('SET FOREIGN_KEY_CHECKS = 1');
          await conn.commit();
        } catch (error) {
          await conn.rollback().catch(() => undefined);
          await conn.query('SET FOREIGN_KEY_CHECKS = 1').catch(() => undefined);
          throw error;
        }
        return all.length;
      });
      if (options.deleteServerBackups) {
        await rm(this.dir(), { recursive: true, force: true });
      }
      this.ctx.logger.warn(
        { deleteServerBackups: options.deleteServerBackups },
        'All data was erased by the owner',
      );
      return { tables };
    } finally {
      this.restoring = false;
    }
  }

  /** Every foreign key must point at a row that exists, or the restore is rolled back. */
  private async assertNoBrokenLinks(conn: Connection): Promise<void> {
    const fks = (await conn.query(
      `SELECT TABLE_NAME AS t, COLUMN_NAME AS c, REFERENCED_TABLE_NAME AS rt, REFERENCED_COLUMN_NAME AS rc
         FROM information_schema.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL`,
    )) as Array<{ t: string; c: string; rt: string; rc: string }>;
    const broken: string[] = [];
    for (const fk of fks) {
      const [row] = (await conn.query(
        `SELECT COUNT(*) AS n FROM \`${fk.t}\` AS child
           LEFT JOIN \`${fk.rt}\` AS parent ON child.\`${fk.c}\` = parent.\`${fk.rc}\`
          WHERE child.\`${fk.c}\` IS NOT NULL AND parent.\`${fk.rc}\` IS NULL`,
      )) as Array<{ n: bigint }>;
      if (Number(row!.n) > 0) broken.push(`${fk.t}.${fk.c}`);
    }
    if (broken.length > 0) {
      throw AppError.conflict(
        isSensitiveTable(broken[0]!.split('.')[0]!)
          ? 'The health and sleep records here belong to an account that isn’t in this backup. Restore a backup that includes health and sleep records. Nothing was changed.'
          : `The backup has records that point at missing data (${broken.slice(0, 3).join(', ')}). Nothing was changed.`,
      );
    }
  }

  /** Encrypted health text only opens with the same HEALTH_DATA_KEY: refuse a restore that would lock it. */
  private checkHealthKey(payload: BackupPayload): void {
    const sealer = new Sealer(this.ctx.config.healthDataKey);
    for (const dump of Object.values(payload.tables)) {
      for (const row of dump.rows) {
        for (const v of row) {
          if (typeof v === 'string' && /^v1\.[\w-]{16}\.[\w-]{22}\./.test(v)) {
            try {
              sealer.open(v);
              return;
            } catch {
              throw AppError.conflict(
                'The health and sleep text in this backup was encrypted with a different HEALTH_DATA_KEY. Set the key from the server that made the backup, then restore. Nothing was changed.',
              );
            }
          }
        }
      }
    }
  }

  // ── Automatic backups ─────────────────────────────────────────────────────

  async settings() {
    return this.ctx.prisma.backupSettings.upsert({
      where: { id: 1 },
      create: { id: 1 },
      update: {},
    });
  }

  async updateSettings(patch: { autoEnabled?: boolean; includeSensitive?: boolean }) {
    await this.settings();
    return this.ctx.prisma.backupSettings.update({
      where: { id: 1 },
      data: {
        ...(patch.autoEnabled !== undefined ? { autoEnabled: patch.autoEnabled } : {}),
        ...(patch.includeSensitive !== undefined
          ? {
              includeSensitive: patch.includeSensitive,
              sensitiveConsentAt: patch.includeSensitive ? new Date() : null,
            }
          : {}),
      },
    });
  }

  async overview(): Promise<BackupOverviewDTO> {
    const [s, records, lastExport] = await Promise.all([
      this.settings(),
      this.ctx.prisma.backupRecord.findMany({
        where: { status: { not: 'DELETED' } },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.ctx.prisma.auditLog.findFirst({
        where: { action: AUDIT_ACTIONS.backupExported },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
    ]);
    return {
      automatic: {
        available: this.config.key !== null,
        keyFromDevelopment: this.config.keyDerived && this.config.key !== null,
        enabled: s.autoEnabled,
        includeSensitive: s.includeSensitive,
        sensitiveConsentAt: s.sensitiveConsentAt?.toISOString() ?? null,
        hour: this.config.hour,
        weeklyDay: this.config.weeklyDay,
        keepDaily: this.config.keepDaily,
        keepWeekly: this.config.keepWeekly,
      },
      files: records.map(toFileDTO),
      lastDownloadedAt: lastExport?.createdAt.toISOString() ?? null,
    };
  }

  /**
   * Makes the day's automatic backups when due: a daily backup (everything except health and
   * sleep records) and, on the weekly day, a full backup (with them, if the owner consented).
   * Each file is read back and checked before it counts; old ones are removed.
   */
  async runDue(now: Date = new Date()): Promise<{ made: number; failed: number }> {
    const key = this.config.key;
    if (!key || this.restoring) return { made: 0, failed: 0 };
    const s = await this.settings();
    if (!s.autoEnabled) return { made: 0, failed: 0 };
    const tz = this.ctx.config.timezone;
    const today = toLocalDate(now, tz);
    const hour =
      Number(
        new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false }).format(
          now,
        ),
      ) % 24;
    if (hour < this.config.hour) return { made: 0, failed: 0 };

    const due: Array<'DAILY' | 'WEEKLY'> = ['DAILY'];
    if (weekdayOf(today) === this.config.weeklyDay) due.push('WEEKLY');
    let made = 0;
    let failed = 0;
    for (const kind of due) {
      const exists = await this.ctx.prisma.backupRecord.findUnique({
        where: { kind_localDate: { kind, localDate: new Date(`${today}T00:00:00.000Z`) } },
      });
      if (exists) continue;
      const ok = await this.writeAutomatic(
        kind,
        today,
        kind === 'WEEKLY' && s.includeSensitive,
        key,
      );
      if (ok) made += 1;
      else failed += 1;
    }
    await this.prune(today);
    return { made, failed };
  }

  private async writeAutomatic(
    kind: 'DAILY' | 'WEEKLY',
    today: string,
    includeSensitive: boolean,
    key: Buffer,
  ) {
    const fileName = `sls-${today}-${kind.toLowerCase()}${BACKUP_EXTENSION}`;
    const path = join(this.dir(), fileName);
    try {
      await mkdir(this.dir(), { recursive: true, mode: 0o700 });
      const file = await this.create(kind, includeSensitive, { serverKey: key });
      await writeFile(path, file, { mode: 0o600 });
      // Read back from disk and open it: a backup only counts once it has been checked.
      const { payload } = await decryptBackup(await readFile(path), { serverKey: key });
      await this.ctx.prisma.backupRecord.create({
        data: {
          id: randomUUID(),
          kind,
          localDate: new Date(`${today}T00:00:00.000Z`),
          fileName,
          sizeBytes: file.length,
          includesSensitive: includeSensitive,
          rowCount: Object.values(payload.manifest.tables).reduce((a, b) => a + b, 0),
          status: 'VERIFIED',
          verifiedAt: new Date(),
        },
      });
      return true;
    } catch (error) {
      this.ctx.logger.error({ err: error, kind }, 'Automatic backup failed');
      await rm(path, { force: true }).catch(() => undefined);
      await this.ctx.prisma.backupRecord
        .create({
          data: {
            id: randomUUID(),
            kind,
            localDate: new Date(`${today}T00:00:00.000Z`),
            fileName,
            sizeBytes: 0,
            includesSensitive: includeSensitive,
            rowCount: 0,
            status: 'FAILED',
            error: (error instanceof Error ? error.message : String(error)).slice(0, 500),
          },
        })
        .catch(() => undefined);
      return false;
    }
  }

  /** Keeps the newest daily and weekly backups; older files are deleted from disk. */
  private async prune(today: string): Promise<void> {
    const keep = { DAILY: this.config.keepDaily, WEEKLY: this.config.keepWeekly } as const;
    for (const kind of ['DAILY', 'WEEKLY'] as const) {
      const old = await this.ctx.prisma.backupRecord.findMany({
        where: { kind, status: 'VERIFIED' },
        orderBy: { localDate: 'desc' },
        skip: keep[kind],
      });
      for (const r of old) {
        await rm(join(this.dir(), r.fileName), { force: true });
        await this.ctx.prisma.backupRecord.update({
          where: { id: r.id },
          data: { status: 'DELETED' },
        });
      }
    }
    // Failed attempts older than a week only clutter the list.
    await this.ctx.prisma.backupRecord.deleteMany({
      where: {
        status: 'FAILED',
        localDate: { lt: new Date(`${addDays(today, -7)}T00:00:00.000Z`) },
      },
    });
  }

  /** An automatic backup's file, for download, a check, or a restore. */
  async readStored(id: string): Promise<{ record: BackupFileDTO; file: Buffer }> {
    const r = await this.ctx.prisma.backupRecord.findUnique({ where: { id } });
    if (!r || r.status !== 'VERIFIED') throw AppError.notFound('That backup is not on the server.');
    try {
      return { record: toFileDTO(r), file: await readFile(join(this.dir(), r.fileName)) };
    } catch {
      throw AppError.notFound('That backup file is missing from the server’s backup folder.');
    }
  }

  /** Opens a stored backup again and records the result. */
  async verifyStored(id: string): Promise<BackupFileDTO> {
    const { file } = await this.readStored(id);
    const key = this.config.key;
    if (!key) throw AppError.conflict('Automatic backups need BACKUP_KEY on this server.');
    try {
      await decryptBackup(file, { serverKey: key });
      const r = await this.ctx.prisma.backupRecord.update({
        where: { id },
        data: { verifiedAt: new Date(), error: null },
      });
      return toFileDTO(r);
    } catch (error) {
      const r = await this.ctx.prisma.backupRecord.update({
        where: { id },
        data: {
          status: 'FAILED',
          error: error instanceof Error ? error.message.slice(0, 500) : 'Unreadable',
        },
      });
      return toFileDTO(r);
    }
  }

  headerOf(file: Buffer): BackupHeader {
    return readHeader(file).header;
  }
}

function toFileDTO(r: {
  id: string;
  kind: 'DAILY' | 'WEEKLY';
  localDate: Date;
  fileName: string;
  sizeBytes: number;
  includesSensitive: boolean;
  rowCount: number;
  status: 'VERIFIED' | 'FAILED' | 'DELETED';
  error: string | null;
  createdAt: Date;
  verifiedAt: Date | null;
}): BackupFileDTO {
  return {
    id: r.id,
    kind: r.kind,
    date: r.localDate.toISOString().slice(0, 10),
    fileName: r.fileName,
    sizeBytes: r.sizeBytes,
    includesSensitive: r.includesSensitive,
    rowCount: r.rowCount,
    status: r.status,
    error: r.error,
    createdAt: r.createdAt.toISOString(),
    verifiedAt: r.verifiedAt?.toISOString() ?? null,
  };
}

/** Back from JSON for an INSERT. */
function storedValue(v: unknown): unknown {
  if (v && typeof v === 'object' && '$base64' in v) {
    return Buffer.from(String((v as { $base64: string }).$base64), 'base64');
  }
  return v;
}

/** Driver values as JSON: BigInt as text; buffers (none today) as base64 with a marker. */
function plainValue(v: unknown): unknown {
  if (typeof v === 'bigint') return v.toString();
  if (Buffer.isBuffer(v)) return { $base64: v.toString('base64') };
  return v;
}
