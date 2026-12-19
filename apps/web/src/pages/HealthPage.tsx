import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, Trash2 } from 'lucide-react';
import {
  HEALTH_RECORD_KINDS,
  HEALTH_RECORD_LABELS,
  addDays,
  todayLocal,
  type HealthRecordDTO,
  type HealthRecordKind,
} from '@sls/shared';
import { healthProfileSchema, healthReportQuerySchema } from '@sls/validation';
import {
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  Field,
  Label,
  SegmentedControl,
  Skeleton,
  Spinner,
  Textarea,
  toast,
} from '@sls/ui';
import { PageHeader } from '../features/finance/finance-ui';
import { EmergencyNote, HealthChecker } from '../features/health/checker';
import { ReadingsPanel } from '../features/health/readings';
import { RecordDialog, RecordSection } from '../features/health/records-ui';
import { useFormErrors } from '../hooks/useFormErrors';
import { errorMessage } from '../services/api';
import { healthApi } from '../services/endpoints';
import { IS_CLAUDE, IS_DEVICE } from '../services/platform';
import { queryKeys } from '../services/query-client';
import { saveTextFile } from '../services/save-file';

type Tab = 'checker' | 'records' | 'readings' | 'appointments' | 'reports';
type Editing = { kind: HealthRecordKind; record: HealthRecordDTO | null } | null;

export function HealthPage() {
  const [tab, setTab] = useState<Tab>('checker');
  const [editing, setEditing] = useState<Editing>(null);
  const status = useQuery({ queryKey: queryKeys.healthStatus, queryFn: healthApi.aiStatus });
  const onEdit = (kind: HealthRecordKind, record: HealthRecordDTO | null) =>
    setEditing({ kind, record });

  useEffect(() => {
    document.title = 'Health Checker AI · SOLO LIVING SCHEDULE';
  }, []);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Health Checker AI"
        subtitle="Optional health records and a symptom checker with strict safety rules. It is not a doctor and not an emergency service."
      />
      {status.data && <EmergencyNote guidance={status.data.emergency} />}
      {/* Five sections don't fit a phone: they scroll sideways in their own strip. */}
      <div className="-mx-1 max-w-full self-start overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        <SegmentedControl
          label="Section"
          value={tab}
          onValueChange={setTab}
          className="w-max"
          options={[
            { value: 'checker', label: 'Checker' },
            { value: 'records', label: 'Records' },
            { value: 'readings', label: 'Readings' },
            { value: 'appointments', label: 'Appointments' },
            { value: 'reports', label: 'Reports & privacy' },
          ]}
        />
      </div>
      {tab === 'checker' && (
        <>
          {status.isPending && <Skeleton className="h-60" />}
          {status.isError && (
            <p className="text-sm text-destructive">{errorMessage(status.error)}</p>
          )}
          {status.data && <HealthChecker status={status.data} />}
        </>
      )}
      {tab === 'records' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <RecordSection kind="symptoms" onEdit={onEdit} empty="No symptoms recorded." />
          <RecordSection kind="medications" onEdit={onEdit} empty="No medications recorded." />
          <RecordSection kind="conditions" onEdit={onEdit} empty="No conditions recorded." />
          <RecordSection kind="allergies" onEdit={onEdit} empty="No allergies recorded." />
          <ProfilePanel />
        </div>
      )}
      {tab === 'readings' && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <ReadingsPanel onEdit={onEdit} />
          <RecordSection kind="readings" onEdit={onEdit} empty="No readings recorded." />
        </div>
      )}
      {tab === 'appointments' && (
        <RecordSection kind="appointments" onEdit={onEdit} empty="No appointments recorded." />
      )}
      {tab === 'reports' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <SummaryPanel />
          <ExportPanel />
          <PrivacyPanel />
        </div>
      )}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && (
          <RecordDialog
            key={`${editing.kind}-${editing.record?.id ?? 'new'}`}
            kind={editing.kind}
            record={editing.record}
            onClose={() => setEditing(null)}
          />
        )}
      </Dialog>
    </div>
  );
}

function ProfilePanel() {
  const q = useQuery({ queryKey: queryKeys.healthProfile, queryFn: healthApi.profile });
  return (
    <section className="glass flex flex-col gap-3 rounded-panel p-5" aria-label="History and goals">
      <h2 className="font-display text-lg font-semibold">History and goals</h2>
      {q.isPending && <Skeleton className="h-24" />}
      {q.data && <ProfileForm initial={q.data.profile} />}
    </section>
  );
}

function ProfileForm({
  initial,
}: {
  initial: { history: string | null; wellnessGoals: string | null; notes: string | null };
}) {
  const qc = useQueryClient();
  const { errors, validate, fromServer } = useFormErrors();
  const [form, setForm] = useState({
    history: initial.history ?? '',
    wellnessGoals: initial.wellnessGoals ?? '',
    notes: initial.notes ?? '',
  });
  const [saving, setSaving] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = validate(healthProfileSchema, form);
    if (!input) return;
    setSaving(true);
    try {
      await healthApi.setProfile(input);
      toast.success('Saved');
      void qc.invalidateQueries({ queryKey: queryKeys.healthProfile });
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  const area = (key: keyof typeof form, label: string) => (
    <div className="flex flex-col gap-2">
      <Label htmlFor={`hp-${key}`}>{label}</Label>
      <Textarea
        id={`hp-${key}`}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
      {errors[key] && <p className="text-sm text-destructive">{errors[key]}</p>}
    </div>
  );
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      {area('history', 'Past illnesses, operations and family history (optional)')}
      {area('wellnessGoals', 'Wellness goals (optional)')}
      {area('notes', 'Notes (optional)')}
      <Button type="submit" variant="outline" className="self-start" disabled={saving}>
        {saving && <Spinner label="Saving" />}
        Save
      </Button>
    </form>
  );
}

function SummaryPanel() {
  const today = todayLocal();
  const [from, setFrom] = useState(addDays(today, -30));
  const [to, setTo] = useState(today);
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const make = async () => {
    setBusy(true);
    try {
      setText((await healthApi.summary(from, to)).summary.text);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      className="glass flex flex-col gap-3 rounded-panel p-5"
      aria-label="Appointment summary"
    >
      <h2 className="font-display text-lg font-semibold">Summary for an appointment</h2>
      <p className="text-sm text-muted-foreground">
        Made by the app from your own records, without AI: symptoms and readings in the dates you
        choose, plus your current conditions, allergies and medications.
      </p>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field
          id="sum-from"
          type="date"
          label="From"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <Field
          id="sum-to"
          type="date"
          label="To"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
        <Button variant="outline" onClick={make} disabled={busy}>
          {busy && <Spinner label="Making" />}
          Make summary
        </Button>
      </div>
      {text !== null && (
        <>
          <pre className="max-h-80 overflow-auto rounded-control bg-surface/60 p-3 font-sans text-sm whitespace-pre-wrap">
            {text}
          </pre>
          <Button
            variant="ghost"
            size="sm"
            className="self-start"
            onClick={() =>
              void navigator.clipboard
                ?.writeText(text)
                .then(() => toast.success('Copied'))
                .catch(() => toast.error("Couldn't copy. Select the text and copy it instead."))
            }
          >
            <Copy aria-hidden />
            Copy summary
          </Button>
        </>
      )}
    </section>
  );
}

function ExportPanel() {
  const today = todayLocal();
  const [from, setFrom] = useState(addDays(today, -90));
  const [to, setTo] = useState(today);
  const [kinds, setKinds] = useState<HealthRecordKind[]>(['symptoms', 'readings']);
  const { errors, validate } = useFormErrors();
  const run = async () => {
    const q = validate(healthReportQuerySchema, { kinds: kinds.join(','), from, to });
    if (!q) return;
    if (kinds.length === 0) {
      toast.error('Choose at least one kind of record');
      return;
    }
    try {
      await saveTextFile(`health-${from}-to-${to}.csv`, await healthApi.exportCsv(kinds, from, to));
    } catch (err) {
      toast.error("The CSV wasn't saved", { description: errorMessage(err) });
    }
  };
  return (
    <section className="glass flex flex-col gap-3 rounded-panel p-5" aria-label="Export records">
      <h2 className="font-display text-lg font-semibold">Export records</h2>
      <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
        <legend className="mb-2 text-sm font-medium">Include</legend>
        {HEALTH_RECORD_KINDS.map((k) => (
          <div key={k} className="flex items-center gap-2 text-sm">
            <Checkbox
              id={`exp-${k}`}
              checked={kinds.includes(k)}
              onCheckedChange={(v) =>
                setKinds((s) => (v === true ? [...s, k] : s.filter((x) => x !== k)))
              }
            />
            <Label htmlFor={`exp-${k}`} className="font-normal">
              {HEALTH_RECORD_LABELS[k].many}
            </Label>
          </div>
        ))}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field
          id="exp-from"
          type="date"
          label="From"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          error={errors.from}
        />
        <Field
          id="exp-to"
          type="date"
          label="To"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          error={errors.to}
        />
        <Button variant="outline" onClick={run}>
          <Download aria-hidden />
          Export CSV
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        The exported file is not encrypted. Keep it somewhere private.
      </p>
    </section>
  );
}

function PrivacyPanel() {
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const wipe = async () => {
    setBusy(true);
    try {
      await healthApi.removeEverything();
      toast.success('All health data deleted');
      setConfirming(false);
      void qc.invalidateQueries({ queryKey: queryKeys.healthAll });
      void qc.invalidateQueries({ queryKey: queryKeys.dashboard });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      className="glass flex flex-col gap-3 rounded-panel p-5 lg:col-span-2"
      aria-label="Privacy"
    >
      <h2 className="font-display text-lg font-semibold">Privacy</h2>
      <p className="text-sm text-muted-foreground">
        {IS_DEVICE
          ? "Your health records are kept in this app's storage on this device. They are not separately encrypted, so keep your phone or computer locked."
          : IS_CLAUDE
            ? 'Your health records are kept in your private storage in Claude, which only you can read. They are not separately encrypted by this app.'
            : 'Everything you write here is encrypted in the database (AES-256-GCM) with a key kept in the server settings. Only dates and times, the kind of reading, and reminder times are stored in the clear so the app can sort and remind.'}{' '}
        Every field is optional, and nothing leaves the app unless you turn on AI checks.
      </p>
      <Button
        variant="outline"
        className="self-start text-destructive"
        onClick={() => setConfirming(true)}
      >
        <Trash2 aria-hidden />
        Delete all health data
      </Button>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent title="Delete all health data?" size="sm">
          <DialogBody>
            <p className="text-sm">
              This deletes every health record, reading, appointment, earlier check and your AI
              choice. Sleep records are kept. It can't be undone.
            </p>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={wipe} disabled={busy}>
              {busy && <Spinner label="Deleting" />}
              Delete everything
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
