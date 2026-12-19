import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Link2, Lock, UserRoundX } from 'lucide-react';
import {
  NOTIFICATION_PREFERENCE_TYPES,
  PARTNER_PERMISSIONS,
  ROLE_PRESETS,
  notificationAllowed,
  type PartnerRole,
  type PresetRole,
  type NotificationPreferences,
  type PartnerPermission,
  type WorkspaceResponse,
} from '@sls/shared';
import { invitationInputSchema } from '@sls/validation';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  Field,
  Label,
  Skeleton,
  Switch,
  cn,
  toast,
} from '@sls/ui';
import { useAccess } from '../../hooks/useAccess';
import { useFormErrors } from '../../hooks/useFormErrors';
import { errorMessage } from '../../services/api';
import { myInvitationsApi, notificationPrefsApi, workspaceApi } from '../../services/endpoints';
import { setSpace } from '../../services/space';
import { useNavigate } from 'react-router';
import { IS_CLAUDE, IS_DEVICE } from '../../services/platform';
import { queryKeys } from '../../services/query-client';
import {
  browserNotificationsSupported,
  readBrowserPreference,
  requestBrowserPermission,
  writeBrowserPreference,
} from './browser-notifications';

const when = (iso: string) =>
  new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));

/** Owner only: invite the partner, set what she may do, and remove her access. */
export function PartnerSection() {
  if (IS_CLAUDE) {
    return (
      <p className="max-w-prose text-sm text-muted-foreground">
        Sharing your schedule with a partner needs the self-hosted version of the app, because each
        of you signs in with your own account.{' '}
        {IS_DEVICE
          ? 'This version keeps everything on your own device.'
          : 'This version inside Claude is private to you.'}
      </p>
    );
  }
  return <PartnerManager />;
}

function PartnerManager() {
  const qc = useQueryClient();
  const ws = useQuery({ queryKey: queryKeys.workspace, queryFn: workspaceApi.get });
  const set = (data: WorkspaceResponse) => {
    qc.setQueryData(queryKeys.workspace, data);
    void qc.invalidateQueries({ queryKey: queryKeys.me });
  };
  const permissions = useMutation({
    mutationFn: (patch: Partial<Record<PartnerPermission, boolean>>) =>
      workspaceApi.setPermissions(patch),
    onSuccess: set,
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (!ws.data) return <Skeleton className="h-40" />;
  const { partner } = ws.data;
  const active = partner?.status === 'ACTIVE';
  if (ws.data.partnerElsewhere)
    return <LeaveWorkspace ownerName={ws.data.partnerElsewhere.ownerName} />;

  return (
    <div className="flex flex-col gap-6">
      {!active && <InvitationsForMe />}
      {active ? (
        <PartnerCard data={ws.data} onChange={set} />
      ) : (
        <InviteForm data={ws.data} onChange={set} />
      )}

      <RolePicker data={ws.data} onChange={set} />

      <div>
        <h3 className="font-medium">What your partner can do</h3>
        <p className="mt-1 max-w-prose text-sm text-muted-foreground">
          Checked by the server on every action. Your private schedules and tasks, health records
          and the AI assistant are never shared. Changing a switch makes the role a custom one.
        </p>
        {PERMISSION_GROUPS.map((group) => (
          <section key={group.title} aria-labelledby={`perm-group-${group.id}`} className="mt-5">
            <h4
              id={`perm-group-${group.id}`}
              className="text-xs font-medium tracking-[0.01em] text-muted-foreground/80 uppercase"
            >
              {group.title}
            </h4>
            <ul className="mt-3 grid gap-4 sm:grid-cols-2">
              {PARTNER_PERMISSIONS.filter((p) => group.keys.includes(p.key)).map((p) => (
                <li key={p.key} className="flex items-start gap-3">
                  <Switch
                    id={`perm-${p.key}`}
                    checked={ws.data.permissions[p.key]}
                    disabled={p.locked || permissions.isPending}
                    onCheckedChange={(v) => permissions.mutate({ [p.key]: v })}
                  />
                  <div>
                    <Label htmlFor={`perm-${p.key}`} className="inline-flex items-center gap-1.5">
                      {p.locked && <Lock aria-hidden className="size-3.5 text-muted-foreground" />}
                      {p.label}
                    </Label>
                    <p className="text-sm text-muted-foreground">{p.description}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

const PERMISSION_GROUPS: ReadonlyArray<{
  id: string;
  title: string;
  keys: readonly PartnerPermission[];
}> = [
  {
    id: 'days',
    title: 'Schedule, tasks and notes',
    keys: [
      'schedule.view',
      'events.view',
      'schedule.create',
      'schedule.edit',
      'schedule.reschedule',
      'schedule.delete',
      'reminders.manage',
      'tasks.assign',
      'tasks.progress',
      'notes.add',
      'productivity.view',
      'routines.suggest',
      'challenges.join',
    ],
  },
  {
    id: 'modules',
    title: 'Shared parts of the app',
    keys: [
      'meals.manage',
      'groceries.manage',
      'household.manage',
      'nutrition.manage',
      'habits.manage',
      'sleep.manage',
      'finance.manage',
      'analytics.view',
    ],
  },
  {
    id: 'never',
    title: 'Never shared',
    keys: ['ai.access', 'security.manage', 'account.delete', 'system.settings'],
  },
];

const ROLE_ORDER: readonly PresetRole[] = ['PARTNER', 'VIEWER', 'HOUSEHOLD'];

/**
 * V2: invitations sent to your own (confirmed) email by someone in this app. Accepting makes you
 * their partner; your own records stay yours and private.
 */
function InvitationsForMe() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const mine = useQuery({ queryKey: ['invitations', 'mine'], queryFn: myInvitationsApi.list });
  const answer = useMutation({
    mutationFn: async ({ id, accept }: { id: string; accept: boolean }) =>
      accept ? myInvitationsApi.accept(id) : myInvitationsApi.decline(id),
    onSuccess: async (res, { accept }) => {
      if (accept && res) {
        toast.success(`You’re now ${res.ownerName}’s partner`);
        await qc.invalidateQueries({ queryKey: queryKeys.me });
        setSpace('workspace');
        navigate('/', { replace: true });
      } else {
        toast.success('Invitation declined');
        void qc.invalidateQueries({ queryKey: ['invitations'] });
      }
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const items = mine.data?.items ?? [];
  if (items.length === 0) return null;
  return (
    <section
      aria-labelledby="my-invitations"
      className="glass-spot flex flex-col gap-3 rounded-panel p-4"
    >
      <h3 id="my-invitations" className="font-medium">
        Invitations for you
      </h3>
      <ul className="flex flex-col gap-3">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1 text-sm">
              <span className="font-medium">{i.ownerName}</span> invited you to be their partner.
              <span className="block text-xs text-muted-foreground">
                Expires {when(i.expiresAt)}. You keep your own account and private records.
              </span>
            </p>
            <Button
              size="sm"
              disabled={answer.isPending}
              onClick={() => answer.mutate({ id: i.id, accept: true })}
            >
              Accept
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={answer.isPending}
              onClick={() => answer.mutate({ id: i.id, accept: false })}
            >
              Decline
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Owner: start from a ready-made role, or name the mix of switches below as their own. */
function RolePicker({
  data,
  onChange,
}: {
  data: WorkspaceResponse;
  onChange: (d: WorkspaceResponse) => void;
}) {
  const [customName, setCustomName] = useState(data.partnerRoleName ?? '');
  const [editingCustom, setEditingCustom] = useState(false);
  const role = useMutation({
    mutationFn: (v: { role: PartnerRole; name?: string | null }) =>
      workspaceApi.setRole(v.role, v.name),
    onSuccess: (d, v) => {
      onChange(d);
      setEditingCustom(false);
      toast.success(
        v.role === 'CUSTOM'
          ? `Saved the role “${v.name || 'Custom role'}”`
          : `Your partner is now a ${ROLE_PRESETS[v.role].label}`,
      );
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const current = data.partnerRole;
  const showCustom = current === 'CUSTOM' || editingCustom;

  const card = (value: PartnerRole, title: string, description: string) => {
    const checked = value === 'CUSTOM' ? showCustom : current === value && !editingCustom;
    return (
      <button
        key={value}
        type="button"
        role="radio"
        aria-checked={checked}
        disabled={role.isPending}
        onClick={() => {
          if (value === 'CUSTOM') setEditingCustom(true);
          else if (value !== current || editingCustom) {
            setEditingCustom(false);
            if (value !== current) role.mutate({ role: value });
          }
        }}
        className={cn(
          'flex flex-col items-start gap-1 rounded-panel border p-3 text-left transition-colors',
          checked
            ? 'border-primary/60 bg-primary/10 shadow-[inset_0_0_0_1px_rgb(101_217_255/0.25)]'
            : 'border-border hover:border-primary/30 hover:bg-[rgb(243_247_252/0.03)]',
        )}
      >
        <span className="text-sm font-medium">{title}</span>
        <span className="text-xs text-muted-foreground">{description}</span>
      </button>
    );
  };

  return (
    <div>
      <h3 id="partner-role-label" className="font-medium">
        Role
      </h3>
      <p className="mt-1 max-w-prose text-sm text-muted-foreground">
        A role sets all the switches below at once. You can still change any of them.
      </p>
      <div
        role="radiogroup"
        aria-labelledby="partner-role-label"
        className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4"
      >
        {ROLE_ORDER.map((r) => card(r, ROLE_PRESETS[r].label, ROLE_PRESETS[r].description))}
        {card(
          'CUSTOM',
          current === 'CUSTOM' && data.partnerRoleName ? data.partnerRoleName : 'Custom role',
          'Your own mix of permissions, with a name you choose.',
        )}
      </div>
      {showCustom && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            role.mutate({ role: 'CUSTOM', name: customName.trim() || null });
          }}
        >
          <Field
            id="custom-role-name"
            label="Role name"
            placeholder="e.g. Caregiver"
            maxLength={40}
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            className="min-w-56"
          />
          <Button type="submit" variant="outline" disabled={role.isPending}>
            Save role
          </Button>
        </form>
      )}
    </div>
  );
}

function PartnerCard({
  data,
  onChange,
}: {
  data: WorkspaceResponse;
  onChange: (d: WorkspaceResponse) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const revoke = useMutation({
    mutationFn: workspaceApi.revokePartner,
    onSuccess: (d) => {
      onChange(d);
      setConfirming(false);
      toast.success('Access removed. Their open screens have been signed out.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const p = data.partner!;
  return (
    <div className="glass-spot flex flex-wrap items-center justify-between gap-4 rounded-xl p-4">
      <div>
        <p className="font-medium">
          {p.displayName} <Badge variant="success">Active</Badge>
        </p>
        <p className="text-sm text-muted-foreground">
          {p.email}. Joined {when(p.joinedAt)}
          {p.lastLoginAt && `, last signed in ${when(p.lastLoginAt)}`}.
        </p>
      </div>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <Button variant="outline" onClick={() => setConfirming(true)}>
          <UserRoundX className="size-4" /> Remove access
        </Button>
        <DialogContent title={`Remove ${p.displayName}’s access?`} size="sm">
          <DialogBody>
            <p className="text-sm text-muted-foreground">
              They are signed out everywhere now and can’t sign in again. Everything they added
              stays on your calendar, marked with their name. You can invite them again later.
            </p>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Keep access
            </Button>
            <Button
              variant="destructive"
              onClick={() => revoke.mutate()}
              disabled={revoke.isPending}
            >
              Remove access
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function InviteForm({
  data,
  onChange,
}: {
  data: WorkspaceResponse;
  onChange: (d: WorkspaceResponse) => void;
}) {
  const qc = useQueryClient();
  const { errors, validate } = useFormErrors();
  const [values, setValues] = useState({ email: '', name: '' });
  const [byEmail, setByEmail] = useState(data.emailDelivery);
  const [emailedTo, setEmailedTo] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const invite = useMutation({
    mutationFn: workspaceApi.invite,
    onSuccess: (res) => {
      setLink(res.link);
      setEmailedTo(res.invitation.delivery === 'EMAIL' ? res.invitation.email : null);
      setValues({ email: '', name: '' });
      void qc.invalidateQueries({ queryKey: queryKeys.workspace });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const cancel = useMutation({
    mutationFn: workspaceApi.cancelInvitation,
    onSuccess: async () => onChange(await workspaceApi.get()),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = validate(invitationInputSchema, {
      email: values.email,
      name: values.name.trim() || null,
      delivery: byEmail && data.emailDelivery ? 'EMAIL' : 'LINK',
    });
    if (parsed) invite.mutate(parsed);
  };
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast.success('Link copied');
    } catch {
      toast.error('Copy the link by selecting it');
    }
  };
  const pending = data.invitations.filter((i) => i.status === 'PENDING');

  return (
    <div className="flex flex-col gap-4">
      {data.partner?.status === 'REVOKED' && (
        <p className="text-sm text-muted-foreground">
          {data.partner.displayName}’s access was removed on {when(data.partner.revokedAt!)}.
        </p>
      )}
      <form
        noValidate
        onSubmit={submit}
        className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      >
        <Field
          id="invite-email"
          label="Partner’s email"
          type="email"
          value={values.email}
          onChange={(e) => setValues((v) => ({ ...v, email: e.target.value }))}
          error={errors.email}
        />
        <Field
          id="invite-name"
          label="Name (optional)"
          value={values.name}
          onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))}
          error={errors.name}
        />
        <Button type="submit" disabled={invite.isPending}>
          <Link2 className="size-4" />{' '}
          {byEmail && data.emailDelivery ? 'Send invitation' : 'Create invitation link'}
        </Button>
      </form>
      {data.emailDelivery ? (
        <label className="-mt-1 flex items-center gap-2 text-sm text-muted-foreground">
          <Checkbox checked={byEmail} onCheckedChange={(v) => setByEmail(v === true)} />
          Email the invitation to them too
        </label>
      ) : (
        <p className="-mt-1 text-xs text-muted-foreground">
          This server can’t send email, so you’ll send the link yourself.
        </p>
      )}
      {link && (
        <Alert variant="info">
          <Link2 aria-hidden className="size-4" />
          <div className="min-w-0 flex-1">
            <p>
              {emailedTo
                ? `We emailed the invitation to ${emailedTo}. You can also send this link yourself. It works once, for 7 days, and is shown only now.`
                : 'Send this link to your partner yourself (a message app is fine). It works once, for 7 days, and is shown only now.'}
            </p>
            <div className="mt-2 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-md bg-background/60 px-2 py-1 text-xs select-all">
                {link}
              </code>
              <Button size="sm" variant="outline" onClick={copy}>
                <Copy className="size-3.5" /> Copy
              </Button>
            </div>
          </div>
        </Alert>
      )}
      {pending.length > 0 && (
        <ul className="flex flex-col gap-2 text-sm">
          {pending.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Waiting for <span className="font-medium">{i.email}</span>. The link expires{' '}
                {when(i.expiresAt)}.
              </span>
              <Button size="sm" variant="ghost" onClick={() => cancel.mutate(i.id)}>
                Cancel invitation
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Someone who joined another person's workspace: they can leave it; their own records stay. */
function LeaveWorkspace({ ownerName }: { ownerName: string }) {
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const leave = useMutation({
    mutationFn: workspaceApi.leave,
    onSuccess: () => {
      toast.success(`You left ${ownerName}’s workspace`);
      void qc.invalidateQueries({ queryKey: queryKeys.me });
      void qc.invalidateQueries({ queryKey: queryKeys.workspace });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div className="flex max-w-prose flex-col gap-3 text-sm">
      <p>
        You’re <span className="font-medium">{ownerName}</span>’s partner. Switch between your own
        life and theirs with the switcher at the top of the menu.
      </p>
      <p className="text-muted-foreground">
        While you’re connected, you can’t invite a partner to your own workspace. Leaving keeps
        everything in your own space; what you added in theirs stays there, with your name.
      </p>
      {confirming ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="destructive" disabled={leave.isPending} onClick={() => leave.mutate()}>
            Leave {ownerName}’s workspace
          </Button>
          <Button variant="ghost" onClick={() => setConfirming(false)}>
            Stay
          </Button>
        </div>
      ) : (
        <div>
          <Button variant="secondary" onClick={() => setConfirming(true)}>
            Leave this partnership…
          </Button>
        </div>
      )}
    </div>
  );
}

/** Each person's own notification choices, including browser notifications on this device. */
export function NotificationPreferencesSection() {
  const qc = useQueryClient();
  const { isPartner, access } = useAccess();
  const prefs = useQuery({
    queryKey: queryKeys.notificationPrefs,
    queryFn: async () => (await notificationPrefsApi.get()).preferences,
    enabled: !IS_CLAUDE,
  });
  const [browserOn, setBrowserOn] = useState(readBrowserPreference);
  const update = useMutation({
    mutationFn: (patch: Partial<NotificationPreferences>) => notificationPrefsApi.update(patch),
    onSuccess: (res) => qc.setQueryData(queryKeys.notificationPrefs, res.preferences),
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (IS_CLAUDE) return null;
  if (!prefs.data) return <Skeleton className="h-32" />;
  const shared = Boolean(access.partner) || isPartner;
  const types = NOTIFICATION_PREFERENCE_TYPES.filter((t) => shared || !t.shared).filter(
    (t) => !isPartner || t.shared,
  );

  const toggleBrowser = async (on: boolean) => {
    if (on && !(await requestBrowserPermission())) {
      toast.error('The browser blocked notifications. Allow them in the site settings first.');
      return;
    }
    writeBrowserPreference(on);
    setBrowserOn(on);
    update.mutate({ browser: on });
  };

  return (
    <div className="flex flex-col gap-5">
      <ul className="grid gap-4 sm:grid-cols-2">
        {types.map((t) => (
          <li key={t.type} className="flex items-start gap-3">
            <Switch
              id={`pref-${t.type}`}
              checked={notificationAllowed(prefs.data, t.type)}
              disabled={update.isPending}
              onCheckedChange={(v) => update.mutate({ types: { [t.type]: v } })}
            />
            <div>
              <Label htmlFor={`pref-${t.type}`}>{t.label}</Label>
              <p className="text-sm text-muted-foreground">{t.description}</p>
            </div>
          </li>
        ))}
      </ul>
      <div className="grid gap-4 border-t border-border/60 pt-4 sm:grid-cols-2">
        <div className="flex items-start gap-3">
          <Switch
            id="pref-browser"
            checked={browserOn && browserNotificationsSupported()}
            disabled={!browserNotificationsSupported()}
            onCheckedChange={(v) => void toggleBrowser(v)}
          />
          <div>
            <Label htmlFor="pref-browser">Browser notifications on this device</Label>
            <p className="text-sm text-muted-foreground">
              Shown when the app is open in a background tab.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <Switch
            id="pref-email"
            checked={prefs.data.email}
            onCheckedChange={(v) => update.mutate({ email: v })}
          />
          <div>
            <Label htmlFor="pref-email">Email me too</Label>
            <p className="text-sm text-muted-foreground">
              Saved for when a mail server is set up on this installation. No emails are sent until
              then.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
