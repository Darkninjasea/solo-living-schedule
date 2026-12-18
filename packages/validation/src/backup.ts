import { z } from 'zod';
import { BACKUP_MIN_PASSPHRASE, ERASE_CONFIRMATION, RESTORE_CONFIRMATION } from '@sls/shared';

const passphrase = z
  .string()
  .min(BACKUP_MIN_PASSPHRASE, `Use at least ${BACKUP_MIN_PASSPHRASE} characters`)
  .max(200, 'Use at most 200 characters');

const currentPassword = z.string().min(1, 'Enter your password').max(200);

export const backupExportSchema = z
  .object({
    passphrase,
    includeSensitive: z.boolean().default(false),
    /** Ticked consent, required to put health and sleep records in the file. */
    sensitiveConsent: z.boolean().default(false),
    password: currentPassword,
  })
  .strict()
  .refine((v) => !v.includeSensitive || v.sensitiveConsent, {
    message: 'Tick the box to agree to include health and sleep records',
    path: ['sensitiveConsent'],
  });
export type BackupExportInput = z.infer<typeof backupExportSchema>;

export const backupRestoreSchema = z
  .object({
    /** A file the owner uploads (base64), or an automatic backup on the server. */
    file: z.string().min(1).max(90_000_000).optional(),
    storedId: z.uuid().optional(),
    passphrase: z.string().max(200).optional(),
    password: currentPassword,
    /** true: only check the file and compare with the data now */
    dryRun: z.boolean().default(true),
    confirm: z.string().optional(),
  })
  .strict()
  .refine((v) => Boolean(v.file) !== Boolean(v.storedId), {
    message: 'Choose a backup file',
    path: ['file'],
  })
  .refine((v) => v.dryRun || v.confirm === RESTORE_CONFIRMATION, {
    message: `Type ${RESTORE_CONFIRMATION} to confirm`,
    path: ['confirm'],
  });
export type BackupRestoreInput = z.infer<typeof backupRestoreSchema>;

export const backupSettingsSchema = z
  .object({
    autoEnabled: z.boolean().optional(),
    includeSensitive: z.boolean().optional(),
    sensitiveConsent: z.boolean().optional(),
  })
  .strict()
  .refine((v) => v.includeSensitive !== true || v.sensitiveConsent === true, {
    message: 'Tick the box to agree to include health and sleep records',
    path: ['sensitiveConsent'],
  });

export const eraseAllSchema = z
  .object({
    password: currentPassword,
    confirm: z.literal(ERASE_CONFIRMATION, { message: `Type ${ERASE_CONFIRMATION} to confirm` }),
    deleteServerBackups: z.boolean().default(false),
  })
  .strict();
