import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  type ScryptOptions,
} from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { AppError } from '../../utils/errors.ts';

/**
 * The .slsbackup file: a short readable header line, then AES-256-GCM over gzip(JSON).
 *
 *   SLSBACKUP1\n
 *   {"format":1,…header…}\n
 *   <12-byte IV><ciphertext><16-byte tag>
 *
 * The header is authenticated as GCM additional data, so changing it (or a single byte of the
 * data) makes the file fail to open. The header holds nothing personal: when and how the backup
 * was made, whether health and sleep records are inside, and how the key is derived.
 */

export const BACKUP_MAGIC = 'SLSBACKUP1';
export const BACKUP_EXTENSION = '.slsbackup';
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** scrypt cost for passphrases: 2^17, about 128 MiB and a fraction of a second. */
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 } as const;
export const MIN_PASSPHRASE_LENGTH = 12;

export type BackupOrigin = 'MANUAL' | 'DAILY' | 'WEEKLY';

export interface BackupHeader {
  format: 1;
  app: 'SOLO LIVING SCHEDULE';
  createdAt: string;
  origin: BackupOrigin;
  includesSensitive: boolean;
  /** Fingerprint of the tables and columns inside; a restore needs the same structure. */
  schema: string;
  key:
    | { mode: 'passphrase'; kdf: 'scrypt'; N: number; r: number; p: number; salt: string }
    | { mode: 'server' };
}

export interface TableDump {
  columns: string[];
  rows: unknown[][];
}

export interface BackupPayload {
  manifest: {
    tables: Record<string, number>;
    /** SHA-256 of the JSON of `tables`, checked after decrypting. */
    sha256: string;
  };
  tables: Record<string, TableDump>;
}

function scrypt(passphrase: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCallback(passphrase.normalize('NFKC'), salt, 32, options, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}

export type KeySource = { passphrase: string } | { serverKey: Buffer };

async function keyFor(header: BackupHeader, source: KeySource): Promise<Buffer> {
  if (header.key.mode === 'server') {
    if (!('serverKey' in source)) {
      throw AppError.invalidField(
        'passphrase',
        'This is an automatic backup from a server. Restore it on the server that made it, from its list of backups.',
      );
    }
    return source.serverKey;
  }
  if (!('passphrase' in source)) {
    throw AppError.invalidField('passphrase', 'Enter the passphrase the backup was made with.');
  }
  const { N, r, p, salt } = header.key;
  return scrypt(source.passphrase, Buffer.from(salt, 'base64'), { N, r, p, maxmem: SCRYPT.maxmem });
}

function digest(tables: Record<string, TableDump>): string {
  return createHash('sha256').update(JSON.stringify(tables)).digest('hex');
}

export async function encryptBackup(
  info: Omit<BackupHeader, 'format' | 'app' | 'key'>,
  tables: Record<string, TableDump>,
  source: KeySource,
): Promise<Buffer> {
  const header: BackupHeader = {
    format: 1,
    app: 'SOLO LIVING SCHEDULE',
    ...info,
    key:
      'passphrase' in source
        ? {
            mode: 'passphrase',
            kdf: 'scrypt',
            N: SCRYPT.N,
            r: SCRYPT.r,
            p: SCRYPT.p,
            salt: randomBytes(16).toString('base64'),
          }
        : { mode: 'server' },
  };
  const key = await keyFor(header, source);
  const payload: BackupPayload = {
    manifest: {
      tables: Object.fromEntries(Object.entries(tables).map(([t, d]) => [t, d.rows.length])),
      sha256: digest(tables),
    },
    tables,
  };
  const headerLine = Buffer.from(JSON.stringify(header), 'utf8');
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(headerLine);
  const plain = gzipSync(Buffer.from(JSON.stringify(payload, bigintSafe), 'utf8'), { level: 6 });
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([
    Buffer.from(`${BACKUP_MAGIC}\n`, 'utf8'),
    headerLine,
    Buffer.from('\n', 'utf8'),
    iv,
    encrypted,
    cipher.getAuthTag(),
  ]);
}

/** Reads the header without decrypting (for lists and checks before asking for a passphrase). */
export function readHeader(file: Buffer): {
  header: BackupHeader;
  headerLine: Buffer;
  body: Buffer;
} {
  const magic = Buffer.from(`${BACKUP_MAGIC}\n`, 'utf8');
  if (file.length < magic.length || !file.subarray(0, magic.length).equals(magic)) {
    throw AppError.invalidField('file', 'This is not a SOLO LIVING SCHEDULE backup file.');
  }
  const end = file.indexOf(0x0a, magic.length);
  if (end < 0 || end - magic.length > 4096) {
    throw AppError.invalidField('file', 'The backup file is damaged (its header is unreadable).');
  }
  const headerLine = file.subarray(magic.length, end);
  let header: BackupHeader;
  try {
    header = JSON.parse(headerLine.toString('utf8')) as BackupHeader;
  } catch {
    throw AppError.invalidField('file', 'The backup file is damaged (its header is unreadable).');
  }
  if (header.format !== 1 || header.app !== 'SOLO LIVING SCHEDULE' || !header.key) {
    throw AppError.invalidField('file', 'This backup was made by a version this app can’t read.');
  }
  return { header, headerLine, body: file.subarray(end + 1) };
}

/**
 * Decrypts and checks a backup: the GCM tag (any changed byte fails), the gzip stream, and the
 * SHA-256 and row counts in the manifest.
 */
export async function decryptBackup(
  file: Buffer,
  source: KeySource,
): Promise<{ header: BackupHeader; payload: BackupPayload }> {
  const { header, headerLine, body } = readHeader(file);
  if (body.length < IV_BYTES + TAG_BYTES) {
    throw AppError.invalidField('file', 'The backup file is damaged (it is cut short).');
  }
  const key = await keyFor(header, source);
  const iv = body.subarray(0, IV_BYTES);
  const tag = body.subarray(body.length - TAG_BYTES);
  const data = body.subarray(IV_BYTES, body.length - TAG_BYTES);
  let plain: Buffer;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(headerLine);
    decipher.setAuthTag(tag);
    plain = Buffer.concat([decipher.update(data), decipher.final()]);
  } catch {
    throw AppError.invalidField(
      header.key.mode === 'passphrase' ? 'passphrase' : 'file',
      header.key.mode === 'passphrase'
        ? 'The passphrase is wrong, or the file was changed or damaged.'
        : 'This backup can’t be opened with this server’s key, or the file was changed or damaged.',
    );
  }
  let payload: BackupPayload;
  try {
    payload = JSON.parse(gunzipSync(plain).toString('utf8')) as BackupPayload;
  } catch {
    throw AppError.invalidField(
      'file',
      'The backup file is damaged (its contents are unreadable).',
    );
  }
  const counts = Object.fromEntries(
    Object.entries(payload.tables ?? {}).map(([t, d]) => [t, d.rows.length]),
  );
  if (
    digest(payload.tables) !== payload.manifest?.sha256 ||
    JSON.stringify(counts) !== JSON.stringify(payload.manifest.tables)
  ) {
    throw AppError.invalidField('file', 'The backup failed its integrity check.');
  }
  return { header, payload };
}

/** BigInt counts and ids from the driver become strings in JSON. */
function bigintSafe(_key: string, value: unknown) {
  return typeof value === 'bigint' ? value.toString() : value;
}
