/** Backup and restore (Phase 8). */

export const BACKUP_MIN_PASSPHRASE = 12;
/** What the owner types to confirm a restore. */
export const RESTORE_CONFIRMATION = 'REPLACE';
/** What the owner types to delete everything. */
export const ERASE_CONFIRMATION = 'DELETE EVERYTHING';

export interface BackupFileDTO {
  id: string;
  kind: 'DAILY' | 'WEEKLY';
  /** Local date the backup belongs to */
  date: string;
  fileName: string;
  sizeBytes: number;
  includesSensitive: boolean;
  rowCount: number;
  status: 'VERIFIED' | 'FAILED' | 'DELETED';
  error: string | null;
  createdAt: string;
  verifiedAt: string | null;
}

export interface BackupOverviewDTO {
  automatic: {
    /** False when the server has no BACKUP_KEY (production). */
    available: boolean;
    /** True in development, where the key is derived rather than configured. */
    keyFromDevelopment: boolean;
    enabled: boolean;
    includeSensitive: boolean;
    sensitiveConsentAt: string | null;
    /** Local hour after which the day's backup is made */
    hour: number;
    /** 0 Sunday … 6 Saturday */
    weeklyDay: number;
    keepDaily: number;
    keepWeekly: number;
  };
  files: BackupFileDTO[];
  /** When the administrator last downloaded a backup; null if never. */
  lastDownloadedAt: string | null;
}

export interface BackupPreviewDTO {
  createdAt: string;
  origin: 'MANUAL' | 'DAILY' | 'WEEKLY';
  includesSensitive: boolean;
  /** False when the backup's tables don't match this database's structure: restore refused. */
  schemaMatches: boolean;
  totalRows: number;
  /** A few familiar tables: rows now and rows in the backup. */
  highlights: Array<{ table: string; label: string; now: number; inBackup: number }>;
  /** The backup has no health and sleep records, and the ones here will be kept. */
  keptSensitive: boolean;
}
