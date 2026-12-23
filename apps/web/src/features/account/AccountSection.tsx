import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, MailWarning } from 'lucide-react';
import type { ProfileDTO } from '@sls/shared';
import { changeEmailSchema, profilePatchSchema } from '@sls/validation';
import { Badge, Button, Field, Skeleton, Spinner, toast } from '@sls/ui';
import { useFormErrors } from '../../hooks/useFormErrors';
import { errorMessage } from '../../services/api';
import { authApi, profileApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';
import { AvatarPicker } from './AvatarPicker';

/** V2 account details: photo, username, date of birth and the email's confirmation. */
export function AccountSection() {
  const profile = useQuery({
    queryKey: queryKeys.profile,
    queryFn: async () => (await profileApi.get()).profile,
  });
  if (profile.isPending) return <Skeleton className="h-40" />;
  if (profile.isError)
    return <p className="text-sm text-destructive">{errorMessage(profile.error)}</p>;
  return (
    <AccountForm
      key={`${profile.data.username}-${profile.data.dateOfBirth}`}
      profile={profile.data}
    />
  );
}

function AccountForm({ profile }: { profile: ProfileDTO }) {
  const qc = useQueryClient();
  const { errors, validate, fromServer } = useFormErrors();
  const [values, setValues] = useState({
    username: profile.username ?? '',
    dateOfBirth: profile.dateOfBirth ?? '',
  });
  const save = useMutation({
    mutationFn: profileApi.update,
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.profile, data.profile);
      void qc.invalidateQueries({ queryKey: queryKeys.me });
      toast.success('Account details saved');
    },
    onError: (e) => {
      if (!fromServer(e)) toast.error(errorMessage(e));
    },
  });
  const resend = useMutation({
    mutationFn: authApi.resendVerification,
    onSuccess: (r) => toast.success(r.message),
    onError: (e) => toast.error(errorMessage(e)),
  });

  const changed =
    values.username !== (profile.username ?? '') ||
    values.dateOfBirth !== (profile.dateOfBirth ?? '');
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const patch: Record<string, unknown> = {};
    if (values.username !== (profile.username ?? '')) patch.username = values.username;
    if (values.dateOfBirth !== (profile.dateOfBirth ?? ''))
      patch.dateOfBirth = values.dateOfBirth || null;
    const parsed = validate(profilePatchSchema, patch);
    if (parsed) save.mutate(parsed);
  };

  return (
    <div className="flex flex-col gap-6">
      <AvatarPicker name={profile.displayName} url={profile.avatarUrl} />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Email</span>
        <span className="font-medium">{profile.email}</span>
        {profile.emailVerified ? (
          <Badge variant="success">
            <BadgeCheck aria-hidden className="size-3.5" /> Confirmed
          </Badge>
        ) : (
          <>
            <Badge variant="warning">
              <MailWarning aria-hidden className="size-3.5" /> Not confirmed yet
            </Badge>
            <Button
              size="sm"
              variant="ghost"
              disabled={resend.isPending}
              onClick={() => resend.mutate()}
            >
              Send the link again
            </Button>
          </>
        )}
      </div>
      <ChangeEmail />
      <form noValidate onSubmit={onSubmit} className="grid max-w-xl gap-5 sm:grid-cols-2">
        <Field
          id="account-username"
          label="Username"
          autoCapitalize="none"
          spellCheck={false}
          hint="You can sign in with it instead of your email."
          value={values.username}
          onChange={(e) => setValues((v) => ({ ...v, username: e.target.value }))}
          error={errors.username}
        />
        <Field
          id="account-dob"
          label="Date of birth (optional)"
          type="date"
          max={new Date().toISOString().slice(0, 10)}
          value={values.dateOfBirth}
          onChange={(e) => setValues((v) => ({ ...v, dateOfBirth: e.target.value }))}
          error={errors.dateOfBirth}
        />
        <div className="sm:col-span-2">
          <Button type="submit" disabled={save.isPending || !changed}>
            {save.isPending && <Spinner label="Saving" />}
            Save account details
          </Button>
        </div>
      </form>
    </div>
  );
}

function ChangeEmail() {
  const qc = useQueryClient();
  const { errors, validate, fromServer } = useFormErrors();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState({ email: '', currentPassword: '' });
  const close = () => {
    setOpen(false);
    setValues({ email: '', currentPassword: '' });
  };
  const change = useMutation({
    mutationFn: profileApi.changeEmail,
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.profile, data.profile);
      void qc.invalidateQueries({ queryKey: queryKeys.me });
      toast.success(`Email changed to ${data.profile.email}`);
      close();
    },
    onError: (e) => {
      if (!fromServer(e)) toast.error(errorMessage(e));
    },
  });
  if (!open)
    return (
      <div>
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
          Change email
        </Button>
      </div>
    );
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = validate(changeEmailSchema, values);
    if (parsed) change.mutate(parsed);
  };
  return (
    <form noValidate onSubmit={onSubmit} className="grid max-w-xl gap-5 sm:grid-cols-2">
      <Field
        id="account-new-email"
        label="New email"
        type="email"
        autoComplete="email"
        value={values.email}
        onChange={(e) => setValues((v) => ({ ...v, email: e.target.value }))}
        error={errors.email}
      />
      <Field
        id="account-email-password"
        label="Current password"
        type="password"
        autoComplete="current-password"
        value={values.currentPassword}
        onChange={(e) => setValues((v) => ({ ...v, currentPassword: e.target.value }))}
        error={errors.currentPassword}
      />
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={change.isPending}>
          {change.isPending && <Spinner label="Saving" />}
          Save new email
        </Button>
        <Button variant="ghost" onClick={close}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
