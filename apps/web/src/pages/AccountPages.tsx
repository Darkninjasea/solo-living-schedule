import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import {
  CircleCheck,
  HeartHandshake,
  KeyRound,
  MailCheck,
  TriangleAlert,
  UserRound,
} from 'lucide-react';
import { forgotPasswordSchema, resetPasswordSchema } from '@sls/validation';
import { Alert, Button, Field, Skeleton, Spinner } from '@sls/ui';
import { useMe, useSetupStatus } from '../hooks/useAuth';
import { useFormErrors } from '../hooks/useFormErrors';
import { AuthLayout } from '../layouts/AuthLayout';
import { errorMessage } from '../services/api';
import { authApi } from '../services/endpoints';

/** Tokens travel after # in emailed links, so they never reach a server log or another site. */
function useHashToken() {
  const [token] = useState(() => window.location.hash.replace(/^#/, ''));
  useEffect(() => {
    if (token) window.history.replaceState(null, '', window.location.pathname);
  }, [token]);
  return token;
}

/** The front door for signed-out visitors. */
export function WelcomePage() {
  const status = useSetupStatus();
  const inviteOnly = status.data?.registration === 'invite-only';
  return (
    <AuthLayout scene="always">
      <h1 className="font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.03em]">
        Run your life on your own, or together.
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        Schedules, tasks, meals, money, sleep, habits and wellness in one private place.
      </p>
      <ul className="mt-6 flex flex-col gap-3">
        <li className="glass flex items-start gap-3 rounded-panel p-4">
          <span
            className="icon-chip grid place-items-center rounded-control size-9 shrink-0"
            aria-hidden
          >
            <UserRound className="size-4" />
          </span>
          <div>
            <p className="font-medium">Solo mode</p>
            <p className="text-sm text-muted-foreground">
              Everything private to you. You can invite a partner any time later.
            </p>
          </div>
        </li>
        <li className="glass flex items-start gap-3 rounded-panel p-4">
          <span
            className="icon-chip grid place-items-center rounded-control size-9 shrink-0"
            aria-hidden
          >
            <HeartHandshake className="size-4" />
          </span>
          <div>
            <p className="font-medium">Partner mode</p>
            <p className="text-sm text-muted-foreground">
              Two accounts, connected. Your partner helps with exactly what you allow.
            </p>
          </div>
        </li>
      </ul>
      <div className="mt-7 flex flex-col gap-3">
        {!inviteOnly && (
          <Button asChild size="lg">
            <Link to="/register">Create an account</Link>
          </Button>
        )}
        <Button asChild size="lg" variant={inviteOnly ? 'default' : 'secondary'}>
          <Link to="/login">Sign in</Link>
        </Button>
        {inviteOnly && (
          <p className="text-sm text-muted-foreground">
            New accounts on this server need a partner invitation link.
          </p>
        )}
      </div>
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const { errors, validate } = useFormErrors();
  const [email, setEmail] = useState('');
  const send = useMutation({ mutationFn: (value: string) => authApi.forgotPassword(value) });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = validate(forgotPasswordSchema, { email });
    if (parsed) send.mutate(parsed.email);
  };

  return (
    <AuthLayout phase={send.isPending ? 'waiting' : send.isError ? 'refused' : 'idle'}>
      <span className="icon-chip grid place-items-center rounded-control mb-5 size-12" aria-hidden>
        <KeyRound className="size-5" />
      </span>
      <h1 className="font-display text-2xl font-semibold tracking-[-0.02em]">
        Forgot your password?
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        Enter the email you signed up with. We’ll send a link to choose a new password.
      </p>
      {send.isSuccess ? (
        <div className="mt-7 flex flex-col gap-4">
          <Alert variant="info">
            <MailCheck aria-hidden />
            <span>{send.data.message}</span>
          </Alert>
          <Link to="/login" className="text-sm text-primary hover:underline">
            Back to sign in
          </Link>
        </div>
      ) : (
        <form noValidate onSubmit={onSubmit} className="mt-7 flex flex-col gap-5">
          {send.isError && (
            <Alert variant="destructive">
              <TriangleAlert aria-hidden />
              <span>{errorMessage(send.error)}</span>
            </Alert>
          )}
          <Field
            id="forgot-email"
            label="Email"
            type="email"
            autoComplete="email"
            inputMode="email"
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={errors.email}
          />
          <Button type="submit" size="lg" disabled={send.isPending}>
            {send.isPending ? <Spinner label="Sending" /> : null}
            Send reset link
          </Button>
          <Link to="/login" className="text-sm text-primary hover:underline">
            Back to sign in
          </Link>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const token = useHashToken();
  const { errors, validate, fromServer } = useFormErrors();
  const [values, setValues] = useState({ password: '', confirmPassword: '' });
  const reset = useMutation({
    mutationFn: authApi.resetPassword,
    onError: (error) => fromServer(error),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = validate(resetPasswordSchema, { token, ...values });
    if (parsed) reset.mutate(parsed);
  };

  return (
    <AuthLayout>
      <span className="icon-chip grid place-items-center rounded-control mb-5 size-12" aria-hidden>
        <KeyRound className="size-5" />
      </span>
      <h1 className="font-display text-2xl font-semibold tracking-[-0.02em]">
        Choose a new password
      </h1>
      {!token ? (
        <Alert variant="destructive" className="mt-7">
          <TriangleAlert aria-hidden />
          <span>
            This link is incomplete. Open the whole link from the email, or{' '}
            <Link to="/forgot-password" className="underline">
              ask for a new one
            </Link>
            .
          </span>
        </Alert>
      ) : reset.isSuccess ? (
        <div className="mt-7 flex flex-col gap-4">
          <Alert variant="success">
            <CircleCheck aria-hidden />
            <span>Your password is changed, and you’re signed out everywhere else.</span>
          </Alert>
          <Button asChild size="lg">
            <Link to="/login">Sign in</Link>
          </Button>
        </div>
      ) : (
        <form noValidate onSubmit={onSubmit} className="mt-7 flex flex-col gap-5">
          {reset.isError && !(reset.error as { details?: unknown[] }).details?.length && (
            <Alert variant="destructive">
              <TriangleAlert aria-hidden />
              <span>
                {errorMessage(reset.error)}{' '}
                <Link to="/forgot-password" className="underline">
                  Ask for a new link
                </Link>
              </span>
            </Alert>
          )}
          <Field
            id="reset-password"
            label="New password"
            type="password"
            autoComplete="new-password"
            autoFocus
            hint="At least 12 characters."
            value={values.password}
            onChange={(e) => setValues((v) => ({ ...v, password: e.target.value }))}
            error={errors.password}
          />
          <Field
            id="reset-confirm"
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            value={values.confirmPassword}
            onChange={(e) => setValues((v) => ({ ...v, confirmPassword: e.target.value }))}
            error={errors.confirmPassword}
          />
          <Button type="submit" size="lg" disabled={reset.isPending}>
            {reset.isPending ? <Spinner label="Saving" /> : null}
            Save new password
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function VerifyEmailPage() {
  const token = useHashToken();
  const me = useMe();
  const sent = useRef(false);
  const verify = useMutation({
    mutationFn: authApi.verifyEmail,
    onSuccess: () => void me.refetch(),
  });
  useEffect(() => {
    if (token && !sent.current) {
      sent.current = true;
      verify.mutate(token);
    }
  }, [token, verify]);

  return (
    <AuthLayout>
      <span className="icon-chip grid place-items-center rounded-control mb-5 size-12" aria-hidden>
        <MailCheck className="size-5" />
      </span>
      <h1 className="font-display text-2xl font-semibold tracking-[-0.02em]">Confirm your email</h1>
      <div className="mt-7 flex flex-col gap-4">
        {!token ? (
          <Alert variant="destructive">
            <TriangleAlert aria-hidden />
            <span>This link is incomplete. Open the whole link from the email.</span>
          </Alert>
        ) : verify.isPending || verify.isIdle ? (
          <Skeleton className="h-14" />
        ) : verify.isSuccess ? (
          <Alert variant="success">
            <CircleCheck aria-hidden />
            <span>{verify.data.message}</span>
          </Alert>
        ) : (
          <Alert variant="destructive">
            <TriangleAlert aria-hidden />
            <span>{errorMessage(verify.error)}</span>
          </Alert>
        )}
        <Button asChild size="lg" variant={verify.isSuccess ? 'default' : 'secondary'}>
          <Link to={me.data ? '/' : '/login'}>{me.data ? 'Open the app' : 'Sign in'}</Link>
        </Button>
      </div>
    </AuthLayout>
  );
}
