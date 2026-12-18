import { useState, type FormEvent, type ReactNode } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Monitor, TriangleAlert } from 'lucide-react';
import {
  APP_CURRENCY_SYMBOL,
  PASSWORD_MIN_LENGTH,
  formatDateTime,
  formatRelative,
  type MeResponse,
} from '@sls/shared';
import { changePasswordSchema, updateProfileSchema } from '@sls/validation';
import {
  Alert,
  Badge,
  Button,
  Field,
  Label,
  SegmentedControl,
  Select,
  Skeleton,
  Spinner,
  cn,
  toast,
} from '@sls/ui';
import { useAccess } from '../../hooks/useAccess';
import { useFormErrors } from '../../hooks/useFormErrors';
import { errorMessage } from '../../services/api';
import { auditApi, authApi, settingsApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';
import { describeAction, describeDevice, isWarningAction } from './describe';

export function SettingsSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="glass scroll-mt-24 rounded-shell p-5 sm:p-7"
    >
      <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-10">
        <div>
          <h2
            id={`${id}-heading`}
            className="font-display text-lg font-semibold tracking-[-0.01em]"
          >
            {title}
          </h2>
          {description && (
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{description}</p>
          )}
        </div>
        <div className="min-w-0">{children}</div>
      </div>
    </section>
  );
}

// ── Profile ──────────────────────────────────────────────────────────────────

export function ProfileSection() {
  const settings = useQuery({ queryKey: queryKeys.settings, queryFn: settingsApi.get });
  if (settings.isPending) return <Skeleton className="h-24" />;
  if (settings.isError)
    return <p className="text-sm text-destructive">{errorMessage(settings.error)}</p>;
  // Re-mount the form when the saved name changes so it starts from the stored value.
  return (
    <ProfileForm
      key={settings.data.profile.displayName}
      savedName={settings.data.profile.displayName}
      email={settings.data.profile.email}
    />
  );
}

function ProfileForm({ savedName, email }: { savedName: string; email: string }) {
  const qc = useQueryClient();
  const [displayName, setDisplayName] = useState(savedName);
  const { errors, validate, fromServer } = useFormErrors();

  const save = useMutation({
    mutationFn: settingsApi.updateProfile,
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.settings, data);
      qc.setQueryData<MeResponse | null>(queryKeys.me, (me) =>
        me ? { ...me, user: { ...me.user, displayName: data.profile.displayName } } : me,
      );
      void qc.invalidateQueries({ queryKey: queryKeys.dashboard });
      void qc.invalidateQueries({ queryKey: ['audit-logs'] });
      toast.success('Name saved');
    },
    onError: (error) => {
      if (!fromServer(error))
        toast.error("Your name wasn't saved", { description: errorMessage(error) });
    },
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = validate(updateProfileSchema, { displayName });
    if (parsed) save.mutate(parsed);
  };

  return (
    <form noValidate onSubmit={onSubmit} className="flex max-w-md flex-col gap-5">
      <Field
        id="displayName"
        label="Name"
        autoComplete="name"
        value={displayName}
        onChange={(e) => setDisplayName(e.target.value)}
        error={errors.displayName}
      />
      {email && (
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium">Email</span>
          <span className="text-[0.9375rem] text-muted-foreground">{email}</span>
        </div>
      )}
      <div>
        <Button type="submit" disabled={save.isPending || displayName.trim() === savedName}>
          {save.isPending && <Spinner label="Saving" />}
          Save name
        </Button>
      </div>
    </form>
  );
}

// ── Password ─────────────────────────────────────────────────────────────────

export function PasswordSection() {
  const qc = useQueryClient();
  const [values, setValues] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const { errors, setErrors, validate, fromServer } = useFormErrors();

  const change = useMutation({
    mutationFn: authApi.changePassword,
    onSuccess: () => {
      setValues({ currentPassword: '', newPassword: '', confirm: '' });
      void qc.invalidateQueries({ queryKey: queryKeys.sessions });
      void qc.invalidateQueries({ queryKey: ['audit-logs'] });
      toast.success('Password changed', {
        description: 'Your other devices have been signed out.',
      });
    },
    onError: (error) => {
      if (!fromServer(error))
        toast.error("Your password wasn't changed", { description: errorMessage(error) });
    },
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = validate(changePasswordSchema, {
      currentPassword: values.currentPassword,
      newPassword: values.newPassword,
    });
    if (!parsed) return;
    if (values.newPassword !== values.confirm) {
      setErrors({ confirm: 'Passwords do not match' });
      return;
    }
    change.mutate(parsed);
  };

  const set = (key: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setValues((v) => ({ ...v, [key]: e.target.value }));

  return (
    <form noValidate onSubmit={onSubmit} className="flex max-w-md flex-col gap-5">
      {/* Helps password managers associate the change with the right account. */}
      <input type="text" name="username" autoComplete="username" hidden readOnly />
      <Field
        id="currentPassword"
        label="Current password"
        type="password"
        autoComplete="current-password"
        value={values.currentPassword}
        onChange={set('currentPassword')}
        error={errors.currentPassword}
      />
      <Field
        id="newPassword"
        label="New password"
        type="password"
        autoComplete="new-password"
        value={values.newPassword}
        onChange={set('newPassword')}
        error={errors.newPassword}
        hint={`At least ${PASSWORD_MIN_LENGTH} characters.`}
      />
      <Field
        id="confirmPassword"
        label="Confirm new password"
        type="password"
        autoComplete="new-password"
        value={values.confirm}
        onChange={set('confirm')}
        error={errors.confirm}
      />
      <div>
        <Button type="submit" disabled={change.isPending}>
          {change.isPending && <Spinner label="Changing password" />}
          Change password
        </Button>
      </div>
    </form>
  );
}

// ── Sessions ─────────────────────────────────────────────────────────────────

export function SessionsSection() {
  const qc = useQueryClient();
  // Security data is always refetched when shown, never served from cache.
  const sessions = useQuery({
    queryKey: queryKeys.sessions,
    queryFn: authApi.sessions,
    staleTime: 0,
  });
  const now = new Date();

  const revoke = useMutation({
    mutationFn: authApi.revokeSession,
    onSuccess: () => {
      toast.success('Device signed out');
      void qc.invalidateQueries({ queryKey: queryKeys.sessions });
      void qc.invalidateQueries({ queryKey: queryKeys.dashboard });
      void qc.invalidateQueries({ queryKey: ['audit-logs'] });
    },
    onError: (error) =>
      toast.error("That device wasn't signed out", { description: errorMessage(error) }),
  });

  if (sessions.isPending) return <Skeleton className="h-32" />;
  if (sessions.isError)
    return <p className="text-sm text-destructive">{errorMessage(sessions.error)}</p>;

  return (
    <ul className="flex flex-col divide-y divide-border" aria-label="Signed-in devices">
      {sessions.data.items.map((s) => (
        <li
          key={s.id}
          className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5 first:pt-0 last:pb-0"
        >
          <Monitor aria-hidden className="size-5 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-sm font-medium">
              {describeDevice(s.userAgent)}
              {s.current && <Badge variant="success">This device</Badge>}
            </p>
            <p className="text-xs text-muted-foreground">
              Signed in on {formatDateTime(new Date(s.createdAt))}. Last active{' '}
              {formatRelative(new Date(s.lastSeenAt), now)}
              {s.ipAddress ? ` from ${s.ipAddress}` : ''}.
            </p>
          </div>
          {!s.current && (
            <Button
              variant="outline"
              size="sm"
              disabled={revoke.isPending && revoke.variables === s.id}
              onClick={() => revoke.mutate(s.id)}
            >
              Sign out
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

// ── Security activity ────────────────────────────────────────────────────────

export function ActivitySection() {
  const [page, setPage] = useState(1);
  const [who, setWho] = useState<'all' | 'owner' | 'partner'>('all');
  const { access } = useAccess();
  const activity = useQuery({
    queryKey: queryKeys.audit(page, who),
    queryFn: () => auditApi.list(page, 10, who === 'all' ? undefined : who),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  const filter = access.partner ? (
    <SegmentedControl
      label="Whose activity"
      value={who}
      onValueChange={(v) => {
        setWho(v);
        setPage(1);
      }}
      options={[
        { value: 'all', label: 'Everyone' },
        { value: 'owner', label: 'You' },
        { value: 'partner', label: access.partner.displayName },
      ]}
      className="mb-4"
    />
  ) : null;

  if (activity.isPending) return <Skeleton className="h-48" />;
  if (activity.isError)
    return <p className="text-sm text-destructive">{errorMessage(activity.error)}</p>;

  const { items, totalPages, total } = activity.data;

  return (
    <div>
      {filter}
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No activity recorded yet.</p>
      ) : (
        <ol
          className={cn(
            'flex flex-col divide-y divide-border',
            activity.isFetching && 'opacity-70',
          )}
        >
          {items.map((entry) => {
            const warning = isWarningAction(entry.action);
            return (
              <li key={entry.id} className="flex items-start gap-3 py-3 first:pt-0">
                {warning ? (
                  <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
                ) : (
                  <span
                    aria-hidden
                    className="mt-[0.4rem] size-1.5 shrink-0 rounded-full bg-primary/70"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className={cn('text-sm', warning && 'text-warning')}>
                    {describeAction(entry.action, entry.metadata)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {entry.actor && access.partner ? `${entry.actor.displayName} · ` : ''}
                    {formatDateTime(new Date(entry.createdAt))}
                    {entry.ipAddress ? `, ${entry.ipAddress}` : ''}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {totalPages > 1 && (
        <nav
          aria-label="Activity pages"
          className="mt-4 flex items-center justify-between gap-3 border-t pt-4"
        >
          <p className="text-sm text-muted-foreground">
            Page {page} of {totalPages}, {total} events
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              <ChevronLeft aria-hidden />
              Newer
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Older
              <ChevronRight aria-hidden />
            </Button>
          </div>
        </nav>
      )}
    </div>
  );
}

// ── Region ───────────────────────────────────────────────────────────────────

export function RegionSection() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: queryKeys.settings, queryFn: settingsApi.get });
  const save = useMutation({
    mutationFn: (weekStartsOn: 0 | 1) => settingsApi.updatePreferences({ weekStartsOn }),
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.settings, data);
      void qc.invalidateQueries({ queryKey: queryKeys.dashboard });
      toast.success('Week start saved');
    },
    onError: (error) =>
      toast.error("Your preference wasn't saved", { description: errorMessage(error) }),
  });
  if (!settings.data) return <Skeleton className="h-16" />;
  const { timezone, currency, weekStartsOn } = settings.data.settings;
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid max-w-md grid-cols-[8rem_1fr] gap-y-3 text-sm">
        <dt className="text-muted-foreground">Time zone</dt>
        <dd className="font-medium">{timezone.replace('_', ' ')} (Philippine Time)</dd>
        <dt className="text-muted-foreground">Currency</dt>
        <dd className="font-medium">
          Philippine Peso ({APP_CURRENCY_SYMBOL}, {currency})
        </dd>
      </dl>
      <div className="flex max-w-md flex-col gap-2">
        <Label htmlFor="week-starts-on">Week starts on</Label>
        <Select
          id="week-starts-on"
          value={String(weekStartsOn)}
          disabled={save.isPending}
          onChange={(e) => save.mutate(e.target.value === '0' ? 0 : 1)}
        >
          <option value="1">Monday</option>
          <option value="0">Sunday</option>
        </Select>
        <p className="text-xs text-muted-foreground">
          Used by the week calendar and your weekly summary.
        </p>
      </div>
      <Alert variant="info" className="max-w-xl">
        <span>
          Times are saved in UTC and always shown in Manila time, whatever device you use.
        </span>
      </Alert>
    </div>
  );
}
