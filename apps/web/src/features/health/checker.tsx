import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Copy, Phone, ShieldCheck, Trash2 } from 'lucide-react';
import {
  CARE_LEVEL_TEXT,
  DURATION_UNITS,
  GENERAL_WARNING_SIGNS,
  HEALTH_AI_STATUS_TEXT,
  SEVERITIES,
  SEVERITY_LABELS,
  formatDateTime,
  type DurationUnit,
  type EmergencyGuidance,
  type HealthAiStatusDTO,
  type HealthCheckInput,
  type HealthCheckResultDTO,
  type Severity,
} from '@sls/shared';
import { healthCheckInputSchema } from '@sls/validation';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  Field,
  Label,
  SegmentedControl,
  Select,
  Skeleton,
  Spinner,
  Textarea,
  cn,
  toast,
} from '@sls/ui';
import { useFormErrors } from '../../hooks/useFormErrors';
import { errorMessage } from '../../services/api';
import { healthApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';

const UNIT_LABELS: Record<DurationUnit, string> = {
  HOURS: 'hours',
  DAYS: 'days',
  WEEKS: 'weeks',
  MONTHS: 'months',
};
const LEVEL_TONE = {
  EMERGENCY: 'border-destructive/60 bg-destructive/10',
  URGENT: 'border-warning/50 bg-warning/8',
  SOON: 'border-primary/40 bg-primary/8',
  ROUTINE: 'border-border bg-surface/40',
} as const;

/** Always visible on the Health page. */
export function EmergencyNote({ guidance }: { guidance: EmergencyGuidance }) {
  return (
    <Alert variant="info" role="note" aria-label="Emergency numbers">
      <Phone aria-hidden />
      <p>
        In an emergency, call <strong className="tabular">{guidance.number}</strong> (
        {guidance.serviceName}).
        {guidance.crisisLine && <> For a mental-health crisis: {guidance.crisisLine}.</>} This app
        does not contact anyone for you.
      </p>
    </Alert>
  );
}

function EmergencyStop({ result }: { result: HealthCheckResultDTO }) {
  const e = result.emergency!;
  return (
    <section
      role="alert"
      aria-label="Emergency"
      className="flex flex-col gap-3 rounded-panel border-2 border-destructive/70 bg-destructive/12 p-5"
    >
      <h3 className="flex items-center gap-2 font-display text-xl font-semibold">
        <AlertTriangle aria-hidden className="size-5 text-destructive" />
        {CARE_LEVEL_TEXT.EMERGENCY.title}
      </h3>
      <p>{CARE_LEVEL_TEXT.EMERGENCY.body}</p>
      <ul className="list-disc pl-5 text-sm">
        {result.findings
          .filter((f) => f.level === 'EMERGENCY')
          .map((f) => (
            <li key={f.rule}>{f.reason}</li>
          ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="destructive" size="lg">
          <a href={`tel:${e.number.replace(/[^\d+]/g, '')}`}>
            <Phone aria-hidden />
            Call {e.number}
          </a>
        </Button>
        <span className="text-sm text-muted-foreground">{e.serviceName}</span>
      </div>
      {e.crisis && e.crisisLine && (
        <p className="text-sm">
          You don't have to go through this alone. {e.crisisLine}. If you can, tell someone near you
          now.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        The button opens your phone's dialer; the app does not place the call or contact anyone. The
        questionnaire stopped here, and nothing was sent to an AI.
      </p>
    </section>
  );
}

function copy(text: string) {
  void navigator.clipboard
    ?.writeText(text)
    .then(() => toast.success('Copied'))
    .catch(() => toast.error("Couldn't copy. Select the text and copy it instead."));
}

export function CheckResult({
  result,
  onAnswer,
  busy,
}: {
  result: HealthCheckResultDTO;
  onAnswer?: (answers: Array<{ question: string; answer: string }>) => void;
  busy?: boolean;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  if (result.emergency) {
    return (
      <div className="flex flex-col gap-3">
        <EmergencyStop result={result} />
        <p className="text-xs text-muted-foreground">
          Checked {formatDateTime(new Date(result.createdAt))}
        </p>
      </div>
    );
  }
  return (
    <section
      aria-label="Check result"
      className={cn('flex flex-col gap-4 rounded-panel border p-5', LEVEL_TONE[result.careLevel])}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-xl font-semibold">{result.care.title}</h3>
          <p className="mt-1 text-sm">{result.care.body}</p>
        </div>
        <Badge variant={result.source === 'AI' ? 'default' : 'muted'}>
          {result.source === 'AI' ? 'AI answer, checked by safety rules' : 'Safety rules only'}
        </Badge>
      </div>
      {result.findings.length > 0 && (
        <div className="text-sm">
          <p className="font-medium">Why</p>
          <ul className="list-disc pl-5">
            {result.findings.map((f) => (
              <li key={f.rule}>{f.reason}</li>
            ))}
          </ul>
        </div>
      )}
      {result.aiStatus !== 'USED' && (
        <p className="text-sm text-muted-foreground">{HEALTH_AI_STATUS_TEXT[result.aiStatus]}</p>
      )}
      {result.summary && <p className="text-sm">{result.summary}</p>}
      {result.followUpQuestions.length > 0 && onAnswer && (
        <form
          className="flex flex-col gap-3 rounded-control border border-border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            onAnswer(
              result.followUpQuestions.map((q) => ({
                question: q,
                answer: answers[q]?.trim() ?? '',
              })),
            );
          }}
        >
          <p className="text-sm font-medium">
            A few questions to narrow it down (answer what you can)
          </p>
          {result.followUpQuestions.map((q, i) => (
            <Field
              key={q}
              id={`fu-${i}`}
              label={q}
              value={answers[q] ?? ''}
              onChange={(e) => setAnswers((a) => ({ ...a, [q]: e.target.value }))}
            />
          ))}
          <Button type="submit" variant="outline" className="self-start" disabled={busy}>
            {busy && <Spinner label="Checking" />}
            Continue
          </Button>
        </form>
      )}
      {result.possibleCauses.length > 0 && (
        <div className="text-sm">
          <p className="font-medium">Possible causes (general information, not a diagnosis)</p>
          <ul className="mt-1 flex flex-col gap-1.5">
            {result.possibleCauses.map((c) => (
              <li key={c.name}>
                <span className="font-medium">{c.name}.</span> {c.explanation}
              </li>
            ))}
          </ul>
        </div>
      )}
      {result.careAdvice && <p className="text-sm">{result.careAdvice}</p>}
      {result.selfCare.length > 0 && (
        <div className="text-sm">
          <p className="font-medium">Things that may help you feel more comfortable</p>
          <ul className="list-disc pl-5">
            {result.selfCare.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="text-sm">
        <p className="font-medium">Get emergency help if you notice</p>
        <ul className="list-disc pl-5">
          {[...new Set([...result.warningSigns, ...GENERAL_WARNING_SIGNS])].map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col gap-2 text-sm">
        <div className="flex items-center justify-between gap-2">
          <p className="font-medium">To tell a doctor</p>
          <Button variant="ghost" size="sm" onClick={() => copy(result.appointmentSummary)}>
            <Copy aria-hidden />
            Copy
          </Button>
        </div>
        <p className="rounded-control bg-surface/60 p-3">{result.appointmentSummary}</p>
      </div>
      <p className="text-xs text-muted-foreground">
        {result.uncertainty}
        {result.removedStatements > 0 &&
          ` The app removed ${result.removedStatements} AI ${result.removedStatements === 1 ? 'statement' : 'statements'} that broke its safety rules (such as doses, medication changes or reassurance).`}
        {result.usedRecords &&
          ' Your recorded conditions, allergies and medications were included.'}{' '}
        Checked {formatDateTime(new Date(result.createdAt))}. This is not medical advice and does
        not replace a health professional.
      </p>
    </section>
  );
}

function AiConsent({ status }: { status: HealthAiStatusDTO }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  if (status.provider === 'none') {
    return (
      <p className="text-sm text-muted-foreground">
        No AI is set up, so checks use the app's safety rules only. They look for warning signs and
        tell you what level of care to seek; they can't suggest causes.
      </p>
    );
  }
  const where =
    status.provider === 'claude' ? 'Claude' : 'the AI provider set up on this server (Anthropic)';
  const set = async (granted: boolean) => {
    setBusy(true);
    try {
      await healthApi.setConsent({ kind: 'AI_PROCESSING', granted });
      void qc.invalidateQueries({ queryKey: queryKeys.healthStatus });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      className="flex flex-col gap-2 rounded-control border border-border p-3 text-sm"
      aria-label="AI consent"
      role="group"
    >
      <p className="flex items-center gap-2 font-medium">
        <ShieldCheck aria-hidden className="size-4 text-primary" />
        {status.consent.granted ? 'AI checks are on' : 'AI checks are off'}
      </p>
      <p className="text-muted-foreground">
        With your agreement, what you type into a check is sent to {where}, along with the names of
        your recorded conditions, allergies and medications only if you tick that box for a check.
        Nothing else is sent: not your name, account, other records or notes.
        {status.consent.decidedAt &&
          ` You decided on ${formatDateTime(new Date(status.consent.decidedAt))}.`}
      </p>
      <Button
        variant={status.consent.granted ? 'outline' : 'default'}
        className="self-start"
        disabled={busy}
        onClick={() => set(!status.consent.granted)}
      >
        {status.consent.granted ? 'Stop using AI' : 'I agree, use AI for checks'}
      </Button>
    </div>
  );
}

interface FormState {
  symptom: string;
  amount: string;
  unit: DurationUnit;
  severity: Severity | 'none';
  accompanying: string;
  temperature: string;
  heartRate: string;
  systolic: string;
  diastolic: string;
  includeRecords: boolean;
}
const EMPTY: FormState = {
  symptom: '',
  amount: '',
  unit: 'DAYS',
  severity: 'none',
  accompanying: '',
  temperature: '',
  heartRate: '',
  systolic: '',
  diastolic: '',
  includeRecords: false,
};
const int = (v: string) => (v.trim() === '' ? null : Number(v));

export function HealthChecker({ status }: { status: HealthAiStatusDTO }) {
  const qc = useQueryClient();
  const { errors, validate, fromServer } = useFormErrors();
  const [form, setForm] = useState<FormState>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [thread, setThread] = useState<{
    input: HealthCheckInput;
    result: HealthCheckResultDTO;
  } | null>(null);
  const [historyOpen, setHistoryOpen] = useState<string | null>(null);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setForm((s) => ({ ...s, [k]: v }));

  const records = useQuery({
    queryKey: ['health', 'records', 'context'],
    queryFn: async () => {
      const [c, a, m] = await Promise.all([
        healthApi.list('conditions'),
        healthApi.list('allergies'),
        healthApi.list('medications'),
      ]);
      return [
        ...c.items.filter((r) => r.data.active).map((r) => r.data.name),
        ...a.items.map((r) => `Allergy: ${r.data.name}`),
        ...m.items.filter((r) => r.data.active).map((r) => r.data.name),
      ];
    },
    enabled: status.provider !== 'none' && status.consent.granted,
  });
  const history = useQuery({ queryKey: queryKeys.healthHistory, queryFn: healthApi.history });

  const run = async (input: HealthCheckInput, conversationId: string | null) => {
    setBusy(true);
    try {
      const { result } = await healthApi.check({ conversationId, input });
      setThread({ input, result });
      void qc.invalidateQueries({ queryKey: queryKeys.healthHistory });
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const hasMeasure = [form.temperature, form.heartRate, form.systolic, form.diastolic].some((v) =>
      v.trim(),
    );
    const input = validate(healthCheckInputSchema, {
      symptom: form.symptom,
      duration: form.amount.trim() ? { amount: Number(form.amount), unit: form.unit } : null,
      severity: form.severity === 'none' ? null : form.severity,
      accompanying: form.accompanying,
      measurements: hasMeasure
        ? {
            temperature: form.temperature.trim() || null,
            heartRate: int(form.heartRate),
            systolic: int(form.systolic),
            diastolic: int(form.diastolic),
          }
        : null,
      answers: [],
      includeRecords: form.includeRecords,
    });
    if (!input) return;
    void run(input, null);
  };

  const aiOn = status.provider !== 'none' && status.consent.granted;
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="glass flex flex-col gap-4 rounded-panel p-5" aria-label="Check a symptom">
        <h2 className="font-display text-lg font-semibold">Check a symptom</h2>
        <AiConsent status={status} />
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="hc-symptom">What's wrong?</Label>
            <Textarea
              id="hc-symptom"
              placeholder="Sore throat and a fever since yesterday"
              value={form.symptom}
              onChange={(e) => set('symptom', e.target.value)}
            />
            {errors.symptom && <p className="text-sm text-destructive">{errors.symptom}</p>}
          </div>
          <div className="grid grid-cols-[8rem_10rem] items-end gap-3">
            <Field
              id="hc-amount"
              label="For how long"
              inputMode="numeric"
              value={form.amount}
              onChange={(e) => set('amount', e.target.value)}
              error={errors['duration.amount'] ?? errors.duration}
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor="hc-unit" className="sr-only">
                Unit
              </Label>
              <Select
                id="hc-unit"
                value={form.unit}
                onChange={(e) => set('unit', e.target.value as DurationUnit)}
              >
                {DURATION_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {UNIT_LABELS[u]}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">How bad</span>
            <SegmentedControl
              label="How bad"
              value={form.severity}
              onValueChange={(v) => set('severity', v)}
              className="self-start"
              options={[
                { value: 'none', label: 'Not sure' },
                ...SEVERITIES.map((s) => ({ value: s, label: SEVERITY_LABELS[s] })),
              ]}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="hc-other">Anything else you notice? (optional)</Label>
            <Textarea
              id="hc-other"
              value={form.accompanying}
              onChange={(e) => set('accompanying', e.target.value)}
            />
          </div>
          <fieldset className="grid gap-3 rounded-control border border-border p-3 sm:grid-cols-4">
            <legend className="px-1 text-sm font-medium">Measurements, if you have them</legend>
            <Field
              id="hc-temp"
              label="Temperature (°C)"
              inputMode="decimal"
              value={form.temperature}
              onChange={(e) => set('temperature', e.target.value)}
              error={errors['measurements.temperature']}
            />
            <Field
              id="hc-hr"
              label="Heart rate"
              inputMode="numeric"
              value={form.heartRate}
              onChange={(e) => set('heartRate', e.target.value)}
              error={errors['measurements.heartRate']}
            />
            <Field
              id="hc-sys"
              label="Blood pressure, upper"
              inputMode="numeric"
              value={form.systolic}
              onChange={(e) => set('systolic', e.target.value)}
              error={errors['measurements.systolic']}
            />
            <Field
              id="hc-dia"
              label="Blood pressure, lower"
              inputMode="numeric"
              value={form.diastolic}
              onChange={(e) => set('diastolic', e.target.value)}
              error={errors['measurements.diastolic']}
            />
          </fieldset>
          {aiOn && (records.data?.length ?? 0) > 0 && (
            <div className="flex items-start gap-2 text-sm">
              <Checkbox
                id="hc-records"
                checked={form.includeRecords}
                onCheckedChange={(v) => set('includeRecords', v === true)}
              />
              <Label htmlFor="hc-records" className="font-normal leading-relaxed">
                Include my records, which I confirm are current: {records.data!.join(', ')}
              </Label>
            </div>
          )}
          <Button type="submit" className="self-start" disabled={busy}>
            {busy && <Spinner label="Checking" />}
            Check
          </Button>
          <p className="text-xs text-muted-foreground">
            Safety rules check what you enter first, before any AI. They are cautious, not a
            diagnosis, and not a substitute for a health professional.
          </p>
        </form>
      </section>

      <div className="flex flex-col gap-4">
        {thread ? (
          <CheckResult
            result={thread.result}
            busy={busy}
            onAnswer={(answers) =>
              run(
                { ...thread.input, answers: [...thread.input.answers, ...answers] },
                thread.result.conversationId,
              )
            }
          />
        ) : (
          <section
            className="glass rounded-panel p-5 text-sm text-muted-foreground"
            aria-label="Check result"
          >
            Describe what's wrong and choose Check. The result says what level of care to seek, and
            why.
          </section>
        )}
        <section
          className="glass flex flex-col gap-3 rounded-panel p-5"
          aria-label="Earlier checks"
        >
          <h2 className="font-display text-lg font-semibold">Earlier checks</h2>
          {history.isPending && <Skeleton className="h-10" />}
          {history.data && history.data.items.length === 0 && (
            <p className="text-sm text-muted-foreground">No checks yet.</p>
          )}
          {history.data && history.data.items.length > 0 && (
            <ul className="flex flex-col divide-y divide-border">
              {history.data.items.map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-2 text-sm">
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate text-left hover:underline"
                    onClick={() => setHistoryOpen(c.id)}
                  >
                    {c.title}
                    <span className="text-muted-foreground">
                      , {formatDateTime(new Date(c.updatedAt))}
                      {c.lastCareLevel &&
                        `: ${CARE_LEVEL_TEXT[c.lastCareLevel].title.toLowerCase()}`}
                    </span>
                  </button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete the check "${c.title}"`}
                    onClick={async () => {
                      try {
                        await healthApi.removeConversation(c.id);
                        if (thread?.result.conversationId === c.id) setThread(null);
                        void qc.invalidateQueries({ queryKey: queryKeys.healthHistory });
                      } catch (err) {
                        toast.error(errorMessage(err));
                      }
                    }}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <Dialog open={historyOpen !== null} onOpenChange={(o) => !o && setHistoryOpen(null)}>
        {historyOpen && <ConversationDialog id={historyOpen} />}
      </Dialog>
    </div>
  );
}

function ConversationDialog({ id }: { id: string }) {
  const q = useQuery({
    queryKey: queryKeys.healthConversation(id),
    queryFn: () => healthApi.conversation(id),
  });
  return (
    <DialogContent title={q.data?.conversation.title ?? 'Earlier check'} size="lg">
      <DialogBody className="flex flex-col gap-4">
        {q.isPending && <Skeleton className="h-24" />}
        {q.isError && <p className="text-sm text-destructive">{errorMessage(q.error)}</p>}
        <p className="text-xs text-muted-foreground">
          This is a record of an earlier check. Things may have changed since; check again if you
          still have symptoms.
        </p>
        {q.data?.messages.map((m, i, all) => {
          if (m.role === 'ASSISTANT') return <CheckResult key={m.id} result={m.result} />;
          // Each follow-up repeats the earlier answers; show only the new ones.
          const before = all
            .slice(0, i)
            .filter((x) => x.role === 'USER')
            .at(-1);
          const seen = before?.role === 'USER' ? before.input.answers.length : 0;
          const fresh = m.input.answers.slice(seen);
          return (
            <div key={m.id} className="rounded-control bg-surface/60 p-3 text-sm">
              <p className="text-xs text-muted-foreground">
                You, {formatDateTime(new Date(m.createdAt))}
              </p>
              {fresh.length === 0 ? (
                <p>{m.input.symptom}</p>
              ) : (
                fresh.map((a) => (
                  <p key={a.question}>
                    {a.question} <span className="font-medium">{a.answer || '(no answer)'}</span>
                  </p>
                ))
              )}
            </div>
          );
        })}
      </DialogBody>
    </DialogContent>
  );
}
