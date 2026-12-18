import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import {
  HEALTH_RECORD_LABELS,
  READING_LABELS,
  READING_TYPES,
  SEVERITIES,
  SEVERITY_LABELS,
  describeHealthRecord,
  formatDateTime,
  toLocalDate,
  toLocalTime,
  todayLocal,
  type HealthRecordDTO,
  type HealthRecordKind,
  type ReadingType,
} from '@sls/shared';
import { HEALTH_RECORD_SCHEMAS } from '@sls/validation';
import {
  Badge,
  Button,
  Checkbox,
  DialogBody,
  DialogContent,
  DialogFooter,
  Field,
  Label,
  Select,
  Skeleton,
  Spinner,
  Textarea,
  toast,
} from '@sls/ui';
import { useFormErrors } from '../../hooks/useFormErrors';
import { errorMessage } from '../../services/api';
import { healthApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';

type FormState = Record<string, string | boolean>;

const REMINDER_OPTIONS = [
  { value: '', label: 'No reminder' },
  { value: '30', label: '30 minutes before' },
  { value: '60', label: '1 hour before' },
  { value: '120', label: '2 hours before' },
  { value: '1440', label: '1 day before' },
];

function initialState(kind: HealthRecordKind, r: HealthRecordDTO | null): FormState {
  const d = (r?.data ?? {}) as Record<string, unknown>;
  const s = (k: string) => (typeof d[k] === 'string' ? (d[k] as string) : '');
  switch (kind) {
    case 'conditions':
      return {
        name: s('name'),
        since: s('since'),
        active: r ? Boolean(d.active) : true,
        notes: s('notes'),
      };
    case 'allergies':
      return {
        name: s('name'),
        reaction: s('reaction'),
        severity: s('severity'),
        notes: s('notes'),
      };
    case 'medications':
      return {
        name: s('name'),
        dose: s('dose'),
        schedule: s('schedule'),
        prescribedBy: s('prescribedBy'),
        active: r ? Boolean(d.active) : true,
        notes: s('notes'),
      };
    case 'symptoms':
      return {
        name: s('name'),
        startedOn: s('startedOn') || todayLocal(),
        endedOn: s('endedOn'),
        severity: s('severity'),
        notes: s('notes'),
      };
    case 'readings': {
      const at = d.takenAt ? new Date(d.takenAt as string) : new Date();
      return {
        type: s('type') || 'TEMPERATURE',
        value: s('value'),
        value2: s('value2'),
        date: toLocalDate(at),
        time: toLocalTime(at),
        notes: s('notes'),
      };
    }
    case 'appointments': {
      const at = d.at ? new Date(d.at as string) : null;
      return {
        title: s('title'),
        date: at ? toLocalDate(at) : todayLocal(),
        time: at ? toLocalTime(at) : '09:00',
        provider: s('provider'),
        location: s('location'),
        reason: s('reason'),
        remindMinutesBefore:
          d.remindMinutesBefore === null || d.remindMinutesBefore === undefined
            ? ''
            : String(d.remindMinutesBefore),
        notes: s('notes'),
      };
    }
  }
}

function toInput(kind: HealthRecordKind, f: FormState): Record<string, unknown> {
  const t = (k: string) => (f[k] as string) ?? '';
  const orNull = (k: string) => (t(k).trim() === '' ? null : t(k));
  switch (kind) {
    case 'readings':
      return {
        type: f.type,
        value: t('value'),
        value2: f.type === 'BLOOD_PRESSURE' ? t('value2') : null,
        date: f.date,
        time: f.time,
        notes: t('notes'),
      };
    case 'appointments':
      return {
        ...f,
        remindMinutesBefore:
          t('remindMinutesBefore') === '' ? null : Number(t('remindMinutesBefore')),
      };
    case 'symptoms':
      return { ...f, endedOn: orNull('endedOn'), severity: orNull('severity') };
    case 'allergies':
      return { ...f, severity: orNull('severity') };
    default:
      return { ...f };
  }
}

/** Add or correct one record of any kind. */
export function RecordDialog({
  kind,
  record,
  onClose,
}: {
  kind: HealthRecordKind;
  record: HealthRecordDTO | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { errors, validate, fromServer } = useFormErrors();
  const [form, setForm] = useState<FormState>(() => initialState(kind, record));
  const [saving, setSaving] = useState(false);
  const set = (k: string, v: string | boolean) => setForm((s) => ({ ...s, [k]: v }));
  const label = HEALTH_RECORD_LABELS[kind].one;

  const text = (
    key: string,
    lbl: string,
    props: {
      type?: string;
      placeholder?: string;
      inputMode?: 'decimal' | 'numeric';
      hint?: string;
    } = {},
  ) => (
    <Field
      id={`hr-${key}`}
      label={lbl}
      type={props.type}
      placeholder={props.placeholder}
      inputMode={props.inputMode}
      hint={props.hint}
      value={form[key] as string}
      onChange={(e) => set(key, e.target.value)}
      error={errors[key]}
    />
  );
  const notes = (
    <div className="flex flex-col gap-2">
      <Label htmlFor="hr-notes">Notes</Label>
      <Textarea
        id="hr-notes"
        value={form.notes as string}
        onChange={(e) => set('notes', e.target.value)}
      />
      {errors.notes && <p className="text-sm text-destructive">{errors.notes}</p>}
    </div>
  );
  const severity = (
    <div className="flex flex-col gap-2">
      <Label htmlFor="hr-severity">How bad</Label>
      <Select
        id="hr-severity"
        value={form.severity as string}
        onChange={(e) => set('severity', e.target.value)}
      >
        <option value="">Not recorded</option>
        {SEVERITIES.map((s) => (
          <option key={s} value={s}>
            {SEVERITY_LABELS[s]}
          </option>
        ))}
      </Select>
    </div>
  );
  const active = (lbl: string) => (
    <div className="flex items-center gap-2">
      <Checkbox
        id="hr-active"
        checked={form.active as boolean}
        onCheckedChange={(v) => set('active', v === true)}
      />
      <Label htmlFor="hr-active">{lbl}</Label>
    </div>
  );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = validate(HEALTH_RECORD_SCHEMAS[kind] as never, toInput(kind, form));
    if (!input) return;
    setSaving(true);
    try {
      if (record) await healthApi.update(kind, record.id, input);
      else await healthApi.create(kind, input);
      toast.success(record ? `${label} updated` : `${label} added`);
      void qc.invalidateQueries({ queryKey: queryKeys.healthAll });
      void qc.invalidateQueries({ queryKey: queryKeys.dashboard });
      onClose();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const type = form.type as ReadingType;
  return (
    <DialogContent title={record ? `Edit ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`}>
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          {kind === 'conditions' && (
            <>
              {text('name', 'Condition')}
              {text('since', 'Since (optional)', { placeholder: '2019, or since childhood' })}
              {active('I have this now')}
            </>
          )}
          {kind === 'allergies' && (
            <>
              {text('name', 'Allergic to')}
              {text('reaction', 'Reaction (optional)', { placeholder: 'Hives, swelling…' })}
              {severity}
            </>
          )}
          {kind === 'medications' && (
            <>
              {text('name', 'Medication')}
              <div className="grid gap-3 sm:grid-cols-2">
                {text('dose', 'Dose, as prescribed (optional)')}
                {text('schedule', 'When you take it (optional)')}
              </div>
              {text('prescribedBy', 'Prescribed by (optional)')}
              {active('I take this now')}
              <p className="text-xs text-muted-foreground">
                Record what your prescription or label says. The app never suggests a dose or a
                change.
              </p>
            </>
          )}
          {kind === 'symptoms' && (
            <>
              {text('name', 'Symptom')}
              <div className="grid gap-3 sm:grid-cols-2">
                {text('startedOn', 'Started', { type: 'date' })}
                {text('endedOn', 'Ended (leave empty if ongoing)', { type: 'date' })}
              </div>
              {severity}
            </>
          )}
          {kind === 'readings' && (
            <>
              <div className="flex flex-col gap-2">
                <Label htmlFor="hr-type">Reading</Label>
                <Select id="hr-type" value={type} onChange={(e) => set('type', e.target.value)}>
                  {READING_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {READING_LABELS[t].name} ({READING_LABELS[t].unit})
                    </option>
                  ))}
                </Select>
              </div>
              {type === 'BLOOD_PRESSURE' ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {text('value', 'Upper number (systolic)', { inputMode: 'numeric' })}
                  {text('value2', 'Lower number (diastolic)', { inputMode: 'numeric' })}
                </div>
              ) : (
                text('value', `${READING_LABELS[type].name} (${READING_LABELS[type].unit})`, {
                  inputMode: 'decimal',
                })
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                {text('date', 'Date', { type: 'date' })}
                {text('time', 'Time', { type: 'time' })}
              </div>
            </>
          )}
          {kind === 'appointments' && (
            <>
              {text('title', 'Appointment', { placeholder: 'Check-up' })}
              <div className="grid gap-3 sm:grid-cols-2">
                {text('date', 'Date', { type: 'date' })}
                {text('time', 'Time', { type: 'time' })}
                {text('provider', 'Doctor or clinic (optional)')}
                {text('location', 'Place (optional)')}
              </div>
              {text('reason', 'Reason (optional)')}
              <div className="flex flex-col gap-2">
                <Label htmlFor="hr-remind">Reminder</Label>
                <Select
                  id="hr-remind"
                  value={form.remindMinutesBefore as string}
                  onChange={(e) => set('remindMinutesBefore', e.target.value)}
                >
                  {REMINDER_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
                <p className="text-xs text-muted-foreground">
                  The reminder only says you have an appointment and when, never what it is for.
                </p>
              </div>
            </>
          )}
          {notes}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            {record ? 'Save' : `Add ${label.toLowerCase()}`}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

/** One kind of record as a list with edit and delete. */
export function RecordSection({
  kind,
  onEdit,
  empty,
}: {
  kind: HealthRecordKind;
  onEdit: (kind: HealthRecordKind, record: HealthRecordDTO | null) => void;
  empty: string;
}) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: queryKeys.healthRecords(kind),
    queryFn: () => healthApi.list(kind),
  });
  const label = HEALTH_RECORD_LABELS[kind];
  return (
    <section className="glass flex flex-col gap-3 rounded-panel p-5" aria-label={label.many}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-lg font-semibold">{label.many}</h2>
        <Button variant="outline" size="sm" onClick={() => onEdit(kind, null)}>
          <Plus aria-hidden />
          Add {label.one.toLowerCase()}
        </Button>
      </div>
      {q.isPending && <Skeleton className="h-12" />}
      {q.isError && <p className="text-sm text-destructive">{errorMessage(q.error)}</p>}
      {q.data && q.data.items.length === 0 && (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
      {q.data && q.data.items.length > 0 && (
        <ul className="flex flex-col divide-y divide-border">
          {q.data.items.map((r) => {
            const d = describeHealthRecord(r);
            const when =
              r.kind === 'appointments'
                ? formatDateTime(new Date((r.data as { at: string }).at))
                : r.kind === 'readings'
                  ? formatDateTime(new Date((r.data as { takenAt: string }).takenAt))
                  : null;
            return (
              <li
                key={r.id}
                className="flex flex-wrap items-center gap-3 py-2.5"
                aria-label={d.title}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {d.title}
                    {r.source === 'IMPORT' && (
                      <Badge variant="outline" className="ml-2">
                        Imported
                      </Badge>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {[when, d.details].filter(Boolean).join('; ') || 'No details'}
                  </p>
                </div>
                <div className="flex">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Edit ${d.title}`}
                    onClick={() => onEdit(kind, r)}
                  >
                    <Pencil aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete ${d.title}`}
                    onClick={async () => {
                      try {
                        await healthApi.remove(r.id);
                        toast.success(`${label.one} deleted`);
                        void qc.invalidateQueries({ queryKey: queryKeys.healthAll });
                        void qc.invalidateQueries({ queryKey: queryKeys.dashboard });
                      } catch (err) {
                        toast.error(errorMessage(err));
                      }
                    }}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
