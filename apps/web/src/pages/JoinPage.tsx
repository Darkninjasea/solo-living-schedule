import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HeartHandshake, LogIn, TriangleAlert, UserRoundPlus } from 'lucide-react';
import { registerSchema, type RegisterInput } from '@sls/validation';
import { Alert, Button, Field, Skeleton, Spinner, toast } from '@sls/ui';
import { useApplySignIn } from '../features/account/session';
import { useLogout, useMe } from '../hooks/useAuth';
import { useFormErrors } from '../hooks/useFormErrors';
import { AuthLayout } from '../layouts/AuthLayout';
import { errorMessage } from '../services/api';
import { authApi, workspaceApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';
import { setSpace } from '../services/space';

const REASONS: Record<string, string> = {
  expired: 'This invitation has expired. Ask for a new link.',
  used: 'This invitation has already been used.',
  revoked: 'This invitation was cancelled. Ask for a new link.',
  partner_exists: 'This workspace already has a partner.',
  unknown: 'This invitation link is not valid. Check that you copied all of it.',
};

/** Kept while the person signs in, so they come back to the same invitation. */
const PENDING = 'sls.pendingInvitation';
function readToken(): string {
  const fromHash = window.location.hash.replace(/^#/, '');
  if (fromHash) {
    try {
      sessionStorage.setItem(PENDING, fromHash);
    } catch {
      /* private mode */
    }
    return fromHash;
  }
  try {
    return sessionStorage.getItem(PENDING) ?? '';
  } catch {
    return '';
  }
}
const forgetToken = () => {
  try {
    sessionStorage.removeItem(PENDING);
  } catch {
    /* ignore */
  }
  window.history.replaceState(null, '', '/');
};

/**
 * A partner invitation. Signed in: accept with this account. Not signed in: create an account
 * for the invited email, or sign in to the account that already uses it.
 */
export function JoinPage() {
  const [token] = useState(readToken);
  const me = useMe();
  const logout = useLogout();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const apply = useApplySignIn();

  const preview = useQuery({
    queryKey: ['auth', 'invitation', token],
    queryFn: async () => (await workspaceApi.preview(token)).invitation,
    enabled: token.length > 0,
    retry: false,
  });

  const enterWorkspace = () => {
    forgetToken();
    setSpace('workspace');
    navigate('/', { replace: true });
  };

  const join = useMutation({
    mutationFn: () => workspaceApi.join(token),
    onSuccess: async (res) => {
      toast.success(`You’re now ${res.ownerName}’s partner`);
      await qc.invalidateQueries({ queryKey: queryKeys.me });
      enterWorkspace();
    },
  });

  const invalid = !token
    ? 'unknown'
    : preview.data && !preview.data.valid
      ? preview.data.reason
      : null;
  const owner = preview.data?.ownerName;

  return (
    <AuthLayout>
      <span className="icon-chip grid place-items-center rounded-control mb-5 size-12" aria-hidden>
        <HeartHandshake className="size-5" />
      </span>
      <h1 className="font-display text-2xl font-semibold tracking-[-0.02em]">
        {owner ? `${owner} invited you as their partner` : 'Partner invitation'}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        You keep your own account and your own private records. In {owner ?? 'their'}’s workspace
        you can help with the schedule, tasks and more, within what they allow.
      </p>

      {(preview.isPending && token) || me.isPending ? (
        <Skeleton className="mt-7 h-48" />
      ) : invalid || preview.isError ? (
        <div className="mt-7 flex flex-col gap-4">
          <Alert variant="destructive">
            <TriangleAlert aria-hidden />
            <span>
              {preview.isError ? errorMessage(preview.error) : REASONS[invalid ?? 'unknown']}
            </span>
          </Alert>
          <Link to="/" className="text-sm text-primary hover:underline" onClick={forgetToken}>
            Go to the app
          </Link>
        </div>
      ) : me.data ? (
        <div className="mt-7 flex flex-col gap-4">
          {join.isError && (
            <Alert variant="destructive">
              <TriangleAlert aria-hidden />
              <span>{errorMessage(join.error)}</span>
            </Alert>
          )}
          <p className="text-sm">
            Accept as <span className="font-medium">{me.data.user.displayName}</span> (
            {me.data.user.email}).
          </p>
          <Button size="lg" disabled={join.isPending} onClick={() => join.mutate()}>
            {join.isPending ? (
              <Spinner label="Accepting" />
            ) : (
              <HeartHandshake aria-hidden className="size-4" />
            )}
            Accept invitation
          </Button>
          <button
            type="button"
            className="text-left text-sm text-primary hover:underline"
            onClick={() => logout.mutate()}
          >
            Not you? Sign out and use another account
          </button>
        </div>
      ) : preview.data?.accountExists ? (
        <div className="mt-7 flex flex-col gap-4">
          <p className="text-sm">
            There’s already an account for <span className="font-medium">{preview.data.email}</span>
            . Sign in to it to accept.
          </p>
          <Button size="lg" onClick={() => navigate('/login', { state: { from: '/join' } })}>
            <LogIn aria-hidden className="size-4" /> Sign in to accept
          </Button>
        </div>
      ) : (
        <NewAccountForm
          token={token}
          email={preview.data?.email ?? ''}
          onDone={(data) => {
            apply(data);
            enterWorkspace();
          }}
        />
      )}
    </AuthLayout>
  );
}

function NewAccountForm({
  token,
  email,
  onDone,
}: {
  token: string;
  email: string;
  onDone: (data: Awaited<ReturnType<typeof authApi.register>>) => void;
}) {
  const { errors, validate, fromServer } = useFormErrors();
  const [values, setValues] = useState({
    displayName: '',
    username: '',
    password: '',
    confirmPassword: '',
  });
  const register = useMutation({
    mutationFn: (input: RegisterInput) => authApi.register(input),
    onSuccess: onDone,
    onError: (e) => fromServer(e),
  });
  const update = (key: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setValues((v) => ({ ...v, [key]: e.target.value }));

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = validate(registerSchema, {
      ...values,
      email,
      dateOfBirth: null,
      timezone: 'Asia/Manila',
      currency: 'PHP',
      invitationToken: token,
    });
    if (parsed) register.mutate(parsed);
  };

  return (
    <form noValidate onSubmit={onSubmit} className="mt-7 flex flex-col gap-5">
      {register.isError && !errors.email && !errors.username && (
        <Alert variant="destructive">
          <TriangleAlert aria-hidden />
          <span>{errorMessage(register.error)}</span>
        </Alert>
      )}
      <Field
        id="join-email"
        label="Email"
        type="email"
        value={email}
        readOnly
        error={errors.email}
      />
      <Field
        id="join-name"
        label="Full name"
        autoComplete="name"
        autoFocus
        value={values.displayName}
        onChange={update('displayName')}
        error={errors.displayName}
      />
      <Field
        id="join-username"
        label="Username"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        value={values.username}
        onChange={update('username')}
        error={errors.username}
      />
      <Field
        id="join-password"
        label="Create a password"
        type="password"
        autoComplete="new-password"
        hint="At least 12 characters. A few words together work well."
        value={values.password}
        onChange={update('password')}
        error={errors.password}
      />
      <Field
        id="join-confirm"
        label="Confirm password"
        type="password"
        autoComplete="new-password"
        value={values.confirmPassword}
        onChange={update('confirmPassword')}
        error={errors.confirmPassword}
      />
      <Button type="submit" size="lg" disabled={register.isPending} className="mt-1">
        {register.isPending ? (
          <Spinner label="Joining" />
        ) : (
          <UserRoundPlus aria-hidden className="size-4" />
        )}
        Create account and accept
      </Button>
    </form>
  );
}
