import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileLock2,
  RotateCcw,
  ShieldAlert,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import {
  BACKUP_MIN_PASSPHRASE,
  ERASE_CONFIRMATION,
  RESTORE_CONFIRMATION,
  type BackupFileDTO,
  type BackupPreviewDTO,
} from '@sls/shared';
import { Alert, Badge, Button, Checkbox, Field, Label, Skeleton, Switch, toast } from '@sls/ui';
import { PageTitle } from '../components/PageTitle';
import { errorMessage, resetCsrfToken } from '../services/api';
import { backupApi } from '../services/endpoints';
import { IS_CLAUDE, IS_DEVICE } from '../services/platform';
import { queryKeys } from '../services/query-client';
import { saveBlob } from '../services/save-file';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const when = (iso: string) =>
  new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));

const size = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-title`} className="glass-spot rounded-panel p-5 sm:p-6">
      <h2 id={`${id}-title`} className="font-display text-lg font-semibold tracking-[-0.01em]">
        {title}
      </h2>
      <p className="mt-1 max-w-prose text-sm text-muted-foreground">{description}</p>
      <div className="mt-5">{children}</div>
    </section>
  );
}

/** The readable header line of a .slsbackup file, read in the browser before anything is sent. */
interface FileInfo {
  name: string;
  base64: string;
  createdAt: string;
  origin: string;
  includesSensitive: boolean;
  needsPassphrase: boolean;
}

async function readBackupFile(file: File): Promise<FileInfo> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const text = new TextDecoder().decode(bytes.subarray(0, 5000));
  const [magic, headerLine] = text.split('\n');
  if (magic !== 'SLSBACKUP1' || !headerLine) {
    throw new Error('This is not a SOLO LIVING SCHEDULE backup file.');
  }
  const header = JSON.parse(headerLine) as {
    createdAt: string;
    origin: string;
    includesSensitive: boolean;
    key: { mode: string };
  };
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return {
    name: file.name,
    base64: btoa(binary),
    createdAt: header.createdAt,
    origin: header.origin,
    includesSensitive: header.includesSensitive,
    needsPassphrase: header.key.mode === 'passphrase',
  };
}

const ORIGIN_LABEL: Record<string, string> = {
  MANUAL: 'Downloaded backup',
  DAILY: 'Daily automatic backup',
  WEEKLY: 'Weekly full backup',
};

export function BackupPage() {
  useEffect(() => {
    document.title = 'Backup & Restore · SOLO LIVING SCHEDULE';
  }, []);
  const [restoreFrom, setRestoreFrom] = useState<BackupFileDTO | null>(null);

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <header>
        <PageTitle icon={DatabaseBackup}>Backup & Restore</PageTitle>
        <p className="mt-3 max-w-prose text-muted-foreground">
          {IS_DEVICE
            ? 'Keep a safe copy of everything in the app, move it to another phone or computer, and put a copy back.'
            : 'Encrypted copies of everything in the app, and a checked way to put one back.'}
        </p>
      </header>
      {IS_DEVICE ? (
        <>
          <DeviceWhereSection />
          <DeviceExportSection />
          <DeviceRestoreSection />
          <CsvSection />
        </>
      ) : IS_CLAUDE ? (
        <ClaudeEditionNote />
      ) : (
        <>
          <ExportSection />
          <AutomaticSection
            onRestore={(f) => {
              setRestoreFrom(f);
              requestAnimationFrame(() =>
                document
                  .getElementById('restore-title')
                  ?.scrollIntoView({ block: 'start', behavior: 'smooth' }),
              );
            }}
          />
          {/* A new choice starts the restore steps over. */}
          <RestoreSection
            key={restoreFrom?.id ?? 'file'}
            stored={restoreFrom}
            onClearStored={() => setRestoreFrom(null)}
          />
          <CsvSection />
          <EraseSection />
        </>
      )}
    </div>
  );
}

function ClaudeEditionNote() {
  return (
    <Section
      id="claude"
      title="Where your data is kept"
      description="This version keeps your records in your own Claude account storage, which Claude keeps safe for you."
    >
      <p className="max-w-prose text-sm text-muted-foreground">
        Encrypted backup files, automatic backups and restores need the self-hosted version of the
        app. Here you can still download your records as spreadsheets:
      </p>
      <CsvLinks />
    </Section>
  );
}

// ── On-device edition: one JSON file with every record ──────────────────────

const LAST_BACKUP_KEY = 'sls.lastBackupAt';

function readLastBackup(): string | null {
  try {
    return localStorage.getItem(LAST_BACKUP_KEY);
  } catch {
    return null;
  }
}

const manilaDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format();

function DeviceWhereSection() {
  const [kept, setKept] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void import('../local/device-backend')
      .then((m) => m.storageIsKept())
      .then((value) => {
        if (alive) setKept(value);
      });
    return () => {
      alive = false;
    };
  }, []);
  return (
    <Section
      id="where"
      title="Where your data is kept"
      description="On this device only, inside this app. Nothing is sent to a server."
    >
      <ul className="flex max-w-prose flex-col gap-2 text-sm text-muted-foreground">
        <li>
          Each phone or computer keeps its own copy. To use the same data on another device,
          download a backup here and restore it there.
        </li>
        <li>
          If you clear this browser's data or uninstall the app, the records on this device are
          deleted. A recent backup file is your safety net.
        </li>
        {kept === true && (
          <li className="text-success">
            This browser has agreed to keep the app's data even when space runs low.
          </li>
        )}
        {kept === false && (
          <li>
            This browser may clear the data if the device runs very low on space. Installing the app
            to your home screen makes that less likely.
          </li>
        )}
      </ul>
    </Section>
  );
}

function DeviceExportSection() {
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState(readLastBackup);
  const download = async () => {
    setBusy(true);
    try {
      const m = await import('../local/device-backend');
      const backup = await m.exportDeviceData();
      const { records } = m.summarizeBackup(backup);
      m.saveFile(
        `solo-living-schedule-backup-${manilaDate()}.json`,
        JSON.stringify(backup, null, 1),
        'application/json',
      );
      const at = new Date().toISOString();
      try {
        localStorage.setItem(LAST_BACKUP_KEY, at);
      } catch {
        // The date just isn't remembered.
      }
      setLast(at);
      toast.success(`Backup downloaded: ${records} record${records === 1 ? '' : 's'}`);
    } catch (error) {
      toast.error((error as Error | null)?.message || "The backup couldn't be made.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section
      id="backup"
      title="Download a backup"
      description="One file with every record in the app: schedule, tasks, money, meals, habits, sleep, health and settings."
    >
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={busy} onClick={() => void download()}>
          <Download aria-hidden />
          {busy ? 'Preparing…' : 'Download backup'}
        </Button>
        <span className="text-sm text-muted-foreground">
          {last
            ? `Last backup from this device: ${when(last)}`
            : 'No backup downloaded from this device yet.'}
        </span>
      </div>
      <p className="mt-3 max-w-prose text-xs text-muted-foreground">
        The file isn't encrypted and includes your health and money records, so keep it somewhere
        private, such as your own Google Drive.
      </p>
    </Section>
  );
}

function DeviceRestoreSection() {
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const m = await import('../local/device-backend');
      const backup = m.parseDeviceBackup(await file.text());
      const { records, exportedAt } = m.summarizeBackup(backup);
      const question =
        `Replace everything in the app with this backup${exportedAt ? ` from ${when(exportedAt)}` : ''} ` +
        `(${records} record${records === 1 ? '' : 's'})?\n\n` +
        "What's in the app on this device now will be replaced. Download a backup first if you might want it back.";
      if (!window.confirm(question)) {
        setBusy(false);
        return;
      }
      await m.importDeviceData(backup);
      toast.success('Backup restored');
      setTimeout(() => location.reload(), 600);
    } catch (error) {
      toast.error((error as Error | null)?.message || "That backup couldn't be restored.");
      setBusy(false);
    }
  };
  return (
    <Section
      id="restore"
      title="Restore from a backup"
      description="Replaces everything in the app on this device with the records in a backup file."
    >
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        aria-label="Backup file"
        onChange={(e) => void choose(e)}
      />
      <Button variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
        <RotateCcw aria-hidden />
        {busy ? 'Restoring…' : 'Choose a backup file'}
      </Button>
    </Section>
  );
}

// ── Download a backup ───────────────────────────────────────────────────────

function ExportSection() {
  const qc = useQueryClient();
  const overview = useQuery({ queryKey: queryKeys.backup, queryFn: backupApi.overview });
  const last = overview.data?.lastDownloadedAt;
  const [form, setForm] = useState({
    passphrase: '',
    repeat: '',
    includeSensitive: false,
    consent: false,
    password: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const download = useMutation({
    mutationFn: () =>
      backupApi.export({
        passphrase: form.passphrase,
        includeSensitive: form.includeSensitive,
        sensitiveConsent: form.consent,
        password: form.password,
      }),
    onSuccess: (blob) => {
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      saveBlob(`sls-backup-${stamp}.slsbackup`, blob);
      void qc.invalidateQueries({ queryKey: queryKeys.backup });
      toast.success('Backup downloaded. Keep the passphrase somewhere safe.');
      setForm((f) => ({ ...f, password: '' }));
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (form.passphrase.length < BACKUP_MIN_PASSPHRASE) {
      next.passphrase = `Use at least ${BACKUP_MIN_PASSPHRASE} characters`;
    }
    if (form.repeat !== form.passphrase) next.repeat = 'The two passphrases are different';
    if (form.includeSensitive && !form.consent) next.consent = 'Tick the box to include them';
    if (!form.password) next.password = 'Enter your password';
    setErrors(next);
    if (Object.keys(next).length === 0) download.mutate();
  };
  return (
    <Section
      id="export"
      title="Download a backup"
      description="A single encrypted file with all your records. You choose the passphrase; without it nobody can open the file, you included."
    >
      {last !== undefined && (
        <p className="mb-5 text-sm">
          {last ? `Last downloaded ${when(last)}.` : "You haven't downloaded a backup yet."}
        </p>
      )}
      <form noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field
          id="backup-passphrase"
          label="Passphrase"
          type="password"
          autoComplete="new-password"
          hint={`At least ${BACKUP_MIN_PASSPHRASE} characters. A few unrelated words work well.`}
          value={form.passphrase}
          onChange={(e) => setForm((f) => ({ ...f, passphrase: e.target.value }))}
          error={errors.passphrase}
        />
        <Field
          id="backup-repeat"
          label="Type it again"
          type="password"
          autoComplete="new-password"
          value={form.repeat}
          onChange={(e) => setForm((f) => ({ ...f, repeat: e.target.value }))}
          error={errors.repeat}
        />
        <div className="sm:col-span-2 flex flex-col gap-3">
          <label className="flex items-start gap-3 text-sm">
            <Switch
              checked={form.includeSensitive}
              onCheckedChange={(v) =>
                setForm((f) => ({ ...f, includeSensitive: v, consent: false }))
              }
              aria-describedby="backup-sensitive-help"
            />
            <span>
              Include health and sleep records
              <span id="backup-sensitive-help" className="block text-muted-foreground">
                Off by default. They are sensitive; include them only in a file you will keep safe.
              </span>
            </span>
          </label>
          {form.includeSensitive && (
            <div className="flex items-start gap-3 rounded-control border border-warning/40 bg-warning/5 p-3 text-sm">
              <Checkbox
                id="backup-consent"
                checked={form.consent}
                onCheckedChange={(v) => setForm((f) => ({ ...f, consent: v === true }))}
                aria-invalid={Boolean(errors.consent)}
              />
              <Label htmlFor="backup-consent" className="font-normal leading-relaxed">
                I agree to put my health records, symptoms, medications and sleep logs in this file,
                encrypted with my passphrase.
              </Label>
            </div>
          )}
          {errors.consent && <p className="text-sm text-destructive">{errors.consent}</p>}
        </div>
        <Field
          id="backup-password"
          label="Your password"
          type="password"
          autoComplete="current-password"
          hint="To confirm it's you."
          value={form.password}
          onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
          error={errors.password}
        />
        <div className="flex items-end">
          <Button type="submit" disabled={download.isPending}>
            <Download aria-hidden />
            {download.isPending ? 'Encrypting…' : 'Download backup'}
          </Button>
        </div>
      </form>
    </Section>
  );
}

// ── Automatic backups ───────────────────────────────────────────────────────

function AutomaticSection({ onRestore }: { onRestore: (f: BackupFileDTO) => void }) {
  const qc = useQueryClient();
  const overview = useQuery({ queryKey: queryKeys.backup, queryFn: backupApi.overview });
  const [consenting, setConsenting] = useState(false);
  const [consent, setConsent] = useState(false);
  const settings = useMutation({
    mutationFn: backupApi.settings,
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.backup, data);
      setConsenting(false);
      setConsent(false);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const verify = useMutation({
    mutationFn: backupApi.verify,
    onSuccess: ({ file }) => {
      void qc.invalidateQueries({ queryKey: queryKeys.backup });
      if (file.status === 'VERIFIED') toast.success('The backup opened and passed its checks.');
      else toast.error(`The backup failed its check: ${file.error ?? 'unreadable'}`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const download = async (f: BackupFileDTO) => {
    try {
      saveBlob(f.fileName, await backupApi.download(f.id));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (!overview.data) return <Skeleton className="h-56" />;
  const a = overview.data.automatic;
  const files = overview.data.files;
  return (
    <Section
      id="automatic"
      title="Automatic backups"
      description={`Every day after ${a.hour}:00 a backup of everything except health and sleep records, and every ${WEEKDAYS[a.weeklyDay]} a full backup. Each one is opened and checked after it is written. The newest ${a.keepDaily} daily and ${a.keepWeekly} weekly backups are kept on the server.`}
    >
      {!a.available ? (
        <Alert variant="warning">
          <ShieldAlert aria-hidden />
          <span>
            Automatic backups are off on this server: it has no backup key. Set{' '}
            <code>BACKUP_KEY</code> (32 random bytes, base64) and restart. Downloaded backups still
            work, and the app reminds you every week to make one.
          </span>
        </Alert>
      ) : (
        <div className="flex flex-col gap-5">
          {a.keyFromDevelopment && (
            <Alert variant="info">
              <FileLock2 aria-hidden />
              <span>
                This development server makes its backup key from <code>SESSION_SECRET</code>. In
                production set <code>BACKUP_KEY</code>, and keep a copy of it: backups only open
                with the key that made them.
              </span>
            </Alert>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex items-start gap-3 text-sm">
              <Switch
                checked={a.enabled}
                disabled={settings.isPending}
                onCheckedChange={(v) => settings.mutate({ autoEnabled: v })}
              />
              <span>
                Make automatic backups
                <span className="block text-muted-foreground">
                  Stored on the server, encrypted with its key.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-3 text-sm">
              <Switch
                checked={a.includeSensitive || consenting}
                disabled={settings.isPending}
                onCheckedChange={(v) =>
                  v ? setConsenting(true) : settings.mutate({ includeSensitive: false })
                }
              />
              <span>
                Health and sleep records in weekly backups
                <span className="block text-muted-foreground">
                  {a.includeSensitive && a.sensitiveConsentAt
                    ? `You agreed on ${when(a.sensitiveConsentAt)}.`
                    : 'Off: weekly backups leave them out.'}
                </span>
              </span>
            </label>
          </div>
          {consenting && (
            <div className="flex flex-col gap-3 rounded-control border border-warning/40 bg-warning/5 p-4 text-sm">
              <div className="flex items-start gap-3">
                <Checkbox
                  id="auto-consent"
                  checked={consent}
                  onCheckedChange={(v) => setConsent(v === true)}
                />
                <Label htmlFor="auto-consent" className="font-normal leading-relaxed">
                  I agree that weekly backups on this server include my health records, symptoms,
                  medications and sleep logs, encrypted with the server’s backup key.
                </Label>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={!consent || settings.isPending}
                  onClick={() =>
                    settings.mutate({ includeSensitive: true, sensitiveConsent: true })
                  }
                >
                  Include them
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConsenting(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
          {files.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No automatic backups yet. The first one is made after {a.hour}:00.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] text-sm">
                <caption className="sr-only">Backups on the server</caption>
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Date
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Kind
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Size
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Check
                    </th>
                    <th scope="col" className="py-2 font-medium">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {files.map((f) => (
                    <tr key={f.id} className="border-t border-border/60">
                      <td className="py-2 pr-3 tabular">{f.date}</td>
                      <td className="py-2 pr-3">
                        {f.kind === 'WEEKLY' ? 'Weekly full' : 'Daily'}
                        {f.includesSensitive && (
                          <Badge variant="muted" className="ml-2">
                            Health and sleep
                          </Badge>
                        )}
                      </td>
                      <td className="py-2 pr-3 tabular text-muted-foreground">
                        {f.status === 'FAILED'
                          ? ''
                          : `${size(f.sizeBytes)}, ${f.rowCount.toLocaleString()} rows`}
                      </td>
                      <td className="py-2 pr-3">
                        {f.status === 'VERIFIED' ? (
                          <span className="inline-flex items-center gap-1.5 text-success">
                            <CheckCircle2 aria-hidden className="size-4" />
                            Verified
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1.5 text-destructive"
                            title={f.error ?? undefined}
                          >
                            <TriangleAlert aria-hidden className="size-4" />
                            Failed
                          </span>
                        )}
                      </td>
                      <td className="py-2">
                        {f.status === 'VERIFIED' && (
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="ghost" onClick={() => void download(f)}>
                              Download
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => verify.mutate(f.id)}>
                              Check again
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => onRestore(f)}>
                              Restore
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

// ── Restore ─────────────────────────────────────────────────────────────────

function RestoreSection({
  stored,
  onClearStored,
}: {
  stored: BackupFileDTO | null;
  onClearStored: () => void;
}) {
  const qc = useQueryClient();
  const [file, setFile] = useState<FileInfo | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [password, setPassword] = useState('');
  const [preview, setPreview] = useState<BackupPreviewDTO | null>(null);
  const [typed, setTyped] = useState('');

  const source = stored
    ? { storedId: stored.id }
    : file
      ? { file: file.base64, ...(file.needsPassphrase ? { passphrase } : {}) }
      : null;

  const check = useMutation({
    mutationFn: () => backupApi.preview({ ...source!, password }),
    onSuccess: ({ preview: p }) => setPreview(p),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const restore = useMutation({
    mutationFn: () => backupApi.restore({ ...source!, password, confirm: typed }),
    onSuccess: ({ rows }) => {
      toast.success(`Restored ${rows.toLocaleString()} records. Sign in again.`);
      resetCsrfToken();
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
      qc.setQueryData(queryKeys.me, null);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    setPreview(null);
    setTyped('');
    onClearStored();
    setFileError(null);
    if (!f) return setFile(null);
    try {
      setFile(await readBackupFile(f));
    } catch (error) {
      setFile(null);
      setFileError(error instanceof Error ? error.message : 'The file could not be read.');
    }
  };

  return (
    <Section
      id="restore"
      title="Restore from a backup"
      description="Puts a backup back in place of the data here. You see what is inside first, and nothing changes until you confirm. Everyone is signed out afterwards."
    >
      <div className="flex flex-col gap-4">
        {stored ? (
          <p className="text-sm">
            From the server:{' '}
            <span className="font-medium">
              {stored.kind === 'WEEKLY' ? 'weekly full' : 'daily'} backup of {stored.date}
            </span>
            .{' '}
            <button
              type="button"
              className="cursor-pointer text-primary underline-offset-2 hover:underline"
              onClick={onClearStored}
            >
              Choose a file instead
            </button>
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <Label htmlFor="restore-file">Backup file</Label>
            <input
              id="restore-file"
              type="file"
              accept=".slsbackup"
              onChange={(e) => void pick(e)}
              className="text-sm file:mr-3 file:cursor-pointer file:rounded-control file:border-0 file:bg-surface file:px-3 file:py-2 file:text-foreground"
            />
            {fileError && <p className="text-sm text-destructive">{fileError}</p>}
            {file && (
              <p className="text-sm text-muted-foreground">
                {ORIGIN_LABEL[file.origin] ?? 'Backup'} made {when(file.createdAt)},{' '}
                {file.includesSensitive ? 'with' : 'without'} health and sleep records.
              </p>
            )}
          </div>
        )}
        {(stored || file) && (
          <div className="grid gap-4 sm:grid-cols-2">
            {file?.needsPassphrase && !stored && (
              <Field
                id="restore-passphrase"
                label="Backup passphrase"
                type="password"
                autoComplete="off"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
              />
            )}
            <Field
              id="restore-password"
              label="Your password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <div className="flex items-end sm:col-span-2">
              <Button
                variant="outline"
                disabled={!password || check.isPending}
                onClick={() => check.mutate()}
              >
                <FileLock2 aria-hidden />
                {check.isPending ? 'Opening…' : 'Check backup'}
              </Button>
            </div>
          </div>
        )}
        {preview && (
          <div className="flex flex-col gap-4 rounded-panel border border-border/70 p-4">
            <p className="text-sm">
              <span className="font-medium">{ORIGIN_LABEL[preview.origin]}</span> from{' '}
              {when(preview.createdAt)}: {preview.totalRows.toLocaleString()} records, opened and
              checked.
            </p>
            <table className="w-full max-w-md text-sm">
              <caption className="sr-only">What changes</caption>
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="py-1 font-medium">
                    Records
                  </th>
                  <th scope="col" className="py-1 text-right font-medium">
                    Now
                  </th>
                  <th scope="col" className="py-1 text-right font-medium">
                    After restoring
                  </th>
                </tr>
              </thead>
              <tbody>
                {preview.highlights.map((h) => (
                  <tr key={h.table} className="border-t border-border/50">
                    <td className="py-1">{h.label}</td>
                    <td className="py-1 text-right tabular text-muted-foreground">{h.now}</td>
                    <td className="py-1 text-right tabular">{h.inBackup}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {preview.keptSensitive && (
              <p className="text-sm text-muted-foreground">
                This backup has no health and sleep records, so the ones here are kept as they are.
              </p>
            )}
            {!preview.schemaMatches ? (
              <Alert variant="destructive">
                <TriangleAlert aria-hidden />
                <span>
                  This backup was made with a different version of the database, so it can’t be
                  restored here. Use the app version that made it.
                </span>
              </Alert>
            ) : (
              <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  restore.mutate();
                }}
              >
                <Field
                  id="restore-confirm"
                  label={`Type ${RESTORE_CONFIRMATION} to replace all the data here`}
                  autoComplete="off"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                />
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={typed !== RESTORE_CONFIRMATION || restore.isPending}
                >
                  <RotateCcw aria-hidden />
                  {restore.isPending ? 'Restoring…' : 'Restore backup'}
                </Button>
              </form>
            )}
          </div>
        )}
      </div>
    </Section>
  );
}

// ── CSV ─────────────────────────────────────────────────────────────────────

function CsvLinks() {
  return (
    <ul className="mt-3 flex flex-col gap-2 text-sm">
      <li>
        Income and expenses:{' '}
        <Link to="/finance" className="text-primary hover:underline">
          Finance
        </Link>
        , then Export CSV
      </li>
      <li>
        Health records:{' '}
        <Link to="/health" className="text-primary hover:underline">
          Health Checker
        </Link>
        , then Reports &amp; privacy
      </li>
    </ul>
  );
}

function CsvSection() {
  return (
    <Section
      id="csv"
      title="Spreadsheets"
      description="To open your records in Excel or Google Sheets. These are plain, unencrypted files."
    >
      <CsvLinks />
    </Section>
  );
}

// ── Delete everything ───────────────────────────────────────────────────────

function EraseSection() {
  const qc = useQueryClient();
  const [password, setPassword] = useState('');
  const [typed, setTyped] = useState('');
  const [withBackups, setWithBackups] = useState(false);
  const erase = useMutation({
    mutationFn: () =>
      backupApi.erase({ password, confirm: typed, deleteServerBackups: withBackups }),
    onSuccess: () => {
      resetCsrfToken();
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
      qc.setQueryData(queryKeys.setupStatus, { setupRequired: true, setupTokenRequired: false });
      qc.setQueryData(queryKeys.me, null);
      toast.success('Everything was deleted.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Section
      id="erase"
      title="Delete all data"
      description="Removes every record and your account from this server, so it starts again from the first-run setup. Download a backup first if you might want anything back."
    >
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          erase.mutate();
        }}
      >
        <Field
          id="erase-password"
          label="Your password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Field
          id="erase-confirm"
          label={`Type ${ERASE_CONFIRMATION} to confirm`}
          autoComplete="off"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        <div className="flex items-start gap-3 text-sm sm:col-span-2">
          <Checkbox
            id="erase-backups"
            checked={withBackups}
            onCheckedChange={(v) => setWithBackups(v === true)}
          />
          <Label htmlFor="erase-backups" className="font-normal">
            Also delete the automatic backups stored on the server
          </Label>
        </div>
        <div className="sm:col-span-2">
          <Button
            type="submit"
            variant="destructive"
            disabled={!password || typed !== ERASE_CONFIRMATION || erase.isPending}
          >
            <Trash2 aria-hidden />
            {erase.isPending ? 'Deleting…' : 'Delete all data'}
          </Button>
        </div>
      </form>
    </Section>
  );
}
