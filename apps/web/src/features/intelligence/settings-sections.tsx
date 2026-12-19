import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play } from 'lucide-react';
import type {
  AutomationKind,
  AutomationLogDTO,
  AutomationRuleDTO,
  AutomationsResponse,
} from '@sls/shared';
import type { AutomationRulePatchInput } from '@sls/validation';
import { Badge, Button, Input, Label, Skeleton, Switch, ToggleChips, toast } from '@sls/ui';
import { errorMessage } from '../../services/api';
import { aiApi, automationsApi } from '../../services/endpoints';
import { IS_CLAUDE, IS_DEVICE } from '../../services/platform';
import { queryKeys } from '../../services/query-client';
import { useAiStatus } from './ai-status';

const when = (iso: string) =>
  new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));

/** The owner's choice to use AI, with what it means in plain words. */
export function AiSettingsSection() {
  const status = useAiStatus();
  const qc = useQueryClient();
  const set = useMutation({
    mutationFn: (enabled: boolean) => aiApi.setEnabled(enabled),
    onSuccess: (res) => {
      qc.setQueryData(queryKeys.aiStatus, res.status);
      toast.success(res.status.enabled ? 'AI features are on' : 'AI features are off');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!status.data) return <Skeleton className="h-20" />;
  const s = status.data;
  const who = IS_CLAUDE ? 'Claude' : 'the AI provider set up on your server';
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <Switch
          id="ai-enabled"
          checked={s.enabled}
          disabled={set.isPending}
          onCheckedChange={(v) => set.mutate(v)}
        />
        <div>
          <Label htmlFor="ai-enabled">Use AI features</Label>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            The assistant, written report summaries, recipe ideas and food-photo estimates send the
            records each request needs to {who}. Everything else works without AI. Sleep and health
            details are only included if you also allow it in Health.
          </p>
        </div>
      </div>
      <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
        <li>
          AI here:{' '}
          {s.available
            ? IS_CLAUDE
              ? 'Claude, asked from this page'
              : 'available'
            : IS_DEVICE
              ? 'only in the Claude version of this app'
              : IS_CLAUDE
                ? 'Claude is not available to this app right now'
                : 'not set up (no provider configured on the server)'}
        </li>
        <li>
          Sleep and health data: {s.healthAllowed ? 'allowed in Health' : 'not shared with AI'}
        </li>
        {s.decidedAt && <li>Last changed {when(s.decidedAt)}</li>}
      </ul>
    </div>
  );
}

const WEEKDAYS = [
  { value: '1', label: 'Mon' },
  { value: '2', label: 'Tue' },
  { value: '3', label: 'Wed' },
  { value: '4', label: 'Thu' },
  { value: '5', label: 'Fri' },
  { value: '6', label: 'Sat' },
  { value: '0', label: 'Sun' },
];

const STATUS: Record<
  AutomationLogDTO['status'],
  { text: string; variant: 'success' | 'muted' | 'destructive' }
> = {
  SUCCEEDED: { text: 'Sent', variant: 'success' },
  SKIPPED: { text: 'Nothing to send', variant: 'muted' },
  FAILED: { text: 'Failed', variant: 'destructive' },
};

/** Automation rules: schedules for briefings and reports, switches for reminder families. */
export function AutomationsSection() {
  const qc = useQueryClient();
  const data = useQuery({ queryKey: queryKeys.automations, queryFn: automationsApi.list });
  const update = useMutation({
    mutationFn: ({ kind, patch }: { kind: AutomationKind; patch: AutomationRulePatchInput }) =>
      automationsApi.update(kind, patch),
    onSuccess: (res) => qc.setQueryData(queryKeys.automations, res),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const run = useMutation({
    mutationFn: (kind: AutomationKind) => automationsApi.run(kind),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: queryKeys.automations });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
      void qc.invalidateQueries({ queryKey: queryKeys.reportHistory });
      if (res.log.status === 'FAILED') toast.error(res.log.error ?? 'It failed');
      else
        toast.success(
          res.log.status === 'SKIPPED'
            ? (res.log.message ?? 'Nothing to send')
            : `${res.log.label} sent to your notifications`,
        );
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!data.data) return <Skeleton className="h-40" />;
  const { rules, recent }: AutomationsResponse = data.data;
  const timed = rules.filter((r) => r.trigger === 'time');
  const families = rules.filter((r) => r.trigger !== 'time');
  const patch = (kind: AutomationKind, p: AutomationRulePatchInput) =>
    update.mutate({ kind, patch: p });

  return (
    <div className="flex flex-col gap-6">
      <p className="max-w-prose text-sm text-muted-foreground">
        {IS_CLAUDE
          ? 'These run while the app is open. Anything missed in the last 6 hours runs when you open it, marked as late.'
          : 'These run on the server every minute. A failed run is retried up to 3 times; runs missed in the last 6 hours still happen, marked as late.'}{' '}
        No AI is used.
      </p>
      <ul className="flex flex-col divide-y divide-border/60">
        {timed.map((r) => (
          <TimedRule
            key={r.kind}
            rule={r}
            busy={update.isPending || run.isPending}
            onPatch={(p) => patch(r.kind, p)}
            onRun={() => run.mutate(r.kind)}
          />
        ))}
      </ul>

      <div>
        <h3 className="mb-2 font-medium">Reminders</h3>
        <ul className="grid gap-3 sm:grid-cols-2">
          {families.map((r) => (
            <li key={r.kind} className="flex items-start gap-3">
              <Switch
                id={`rule-${r.kind}`}
                checked={r.enabled}
                disabled={update.isPending}
                onCheckedChange={(v) => patch(r.kind, { enabled: v })}
              />
              <div>
                <Label htmlFor={`rule-${r.kind}`}>{r.label}</Label>
                <p className="text-sm text-muted-foreground">{r.description}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <details className="rounded-xl bg-surface/40 p-4">
        <summary className="cursor-pointer font-medium">Recent runs ({recent.length})</summary>
        {recent.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">Nothing has run yet.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            {recent.map((l) => (
              <li key={l.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="tabular text-muted-foreground">{when(l.finishedAt)}</span>
                <span className="font-medium">{l.label}</span>
                <Badge variant={STATUS[l.status].variant}>{STATUS[l.status].text}</Badge>
                {l.manual && <Badge variant="outline">Run by you</Badge>}
                {l.late && <Badge variant="warning">Late</Badge>}
                {l.attempts > 1 && (
                  <span className="text-muted-foreground">attempt {l.attempts}</span>
                )}
                <span className="basis-full text-muted-foreground">{l.error ?? l.message}</span>
              </li>
            ))}
          </ul>
        )}
      </details>
    </div>
  );
}

function TimedRule({
  rule: r,
  busy,
  onPatch,
  onRun,
}: {
  rule: AutomationRuleDTO;
  busy: boolean;
  onPatch: (p: AutomationRulePatchInput) => void;
  onRun: () => void;
}) {
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0">
      <div className="flex flex-1 items-start gap-3">
        <Switch
          id={`rule-${r.kind}`}
          checked={r.enabled}
          disabled={busy}
          onCheckedChange={(v) => onPatch({ enabled: v })}
        />
        <div>
          <Label htmlFor={`rule-${r.kind}`}>{r.label}</Label>
          <p className="text-sm text-muted-foreground">{r.description}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {r.enabled && r.nextRunAt ? `Next: ${when(r.nextRunAt)}` : 'Off'}
            {r.lastRun &&
              ` · Last: ${STATUS[r.lastRun.status].text.toLowerCase()} ${when(r.lastRun.finishedAt)}`}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 pl-14">
        <label className="sr-only" htmlFor={`time-${r.kind}`}>
          {r.label} time
        </label>
        <Input
          id={`time-${r.kind}`}
          type="time"
          className="w-32"
          value={r.time ?? ''}
          disabled={busy || !r.enabled}
          onChange={(e) => e.target.value && onPatch({ time: e.target.value })}
        />
        <ToggleChips
          label={`${r.label} days`}
          values={(r.weekdays ?? []).map(String)}
          options={WEEKDAYS}
          onValuesChange={(v) => v.length > 0 && onPatch({ weekdays: v.map(Number) })}
        />
        <Button variant="outline" size="sm" onClick={onRun} disabled={busy}>
          <Play className="size-3.5" /> Run now
        </Button>
      </div>
    </li>
  );
}
