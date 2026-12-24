import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Loader2, LockKeyhole, TriangleAlert } from 'lucide-react';
import { loginSchema } from '@sls/validation';
import { Alert, Button, Field } from '@sls/ui';
import { useLogin, useSetupStatus } from '../hooks/useAuth';
import { useFormErrors } from '../hooks/useFormErrors';
import type { SignInStageHandle } from '../features/signin-scene/SignInStage';
import { AuthLayout } from '../layouts/AuthLayout';
import { ApiError, errorMessage } from '../services/api';
import { preloadPath } from './registry';
import { useUiStore } from '../stores/ui';
import { postLoginPath } from '../services/navigation';

export function LoginPage() {
  const stage = useRef<SignInStageHandle>(null);
  const flew = useRef(false);
  const login = useLogin(async () => {
    flew.current = (await stage.current?.enter()) ?? false;
  });
  const navigate = useNavigate();
  const location = useLocation();
  const { errors, validate } = useFormErrors();
  const [values, setValues] = useState({ identifier: '', password: '' });
  const status = useSetupStatus();
  const [formError, setFormError] = useState<{ message: string; locked: boolean } | null>(null);

  const destination = postLoginPath(location.state);
  const setArriving = useUiStore((s) => s.setArriving);

  // The page they are going to downloads while they type.
  useEffect(() => preloadPath(destination), [destination]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const parsed = validate(loginSchema, values);
    if (!parsed) return;
    login.mutate(parsed, {
      onSuccess: () => {
        setArriving(flew.current ? 'light' : 'ring');
        navigate(destination, { replace: true });
      },
      onError: (error) => {
        setFormError({
          message: errorMessage(error),
          locked: error instanceof ApiError && error.code === 'ACCOUNT_LOCKED',
        });
        setValues((v) => ({ ...v, password: '' }));
      },
    });
  };

  return (
    <AuthLayout
      scene="always"
      stage={stage}
      phase={login.isPending ? 'waiting' : formError ? 'refused' : 'idle'}
    >
      <h1 className="font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.03em] lg:text-[2.25rem]">
        Sign in
      </h1>
      <p className="mt-1 text-base text-muted-foreground">
        Welcome back. Pick up where you left off.
      </p>

      <form
        noValidate
        onSubmit={onSubmit}
        onInput={() => stage.current?.touch()}
        className="mt-6 flex flex-col gap-5"
      >
        {formError && (
          <Alert variant={formError.locked ? 'warning' : 'destructive'} className="animate-fade-in">
            {formError.locked ? <LockKeyhole aria-hidden /> : <TriangleAlert aria-hidden />}
            <span>{formError.message}</span>
          </Alert>
        )}
        <Field
          id="identifier"
          label="Email or username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          value={values.identifier}
          onChange={(e) => setValues((v) => ({ ...v, identifier: e.target.value }))}
          error={errors.identifier}
        />
        <Field
          id="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          value={values.password}
          onChange={(e) => setValues((v) => ({ ...v, password: e.target.value }))}
          error={errors.password}
        />
        <Button type="submit" size="lg" disabled={login.isPending} className="mt-1">
          {login.isPending ? (
            <>
              <Loader2 aria-hidden className="animate-spin" />
              Signing in
            </>
          ) : (
            'Sign in'
          )}
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <Link
            to="/forgot-password"
            className="inline-flex min-h-11 items-center text-muted-foreground underline decoration-border underline-offset-4 transition-colors duration-150 hover:text-foreground hover:decoration-current"
          >
            Forgot your password?
          </Link>
          {status.data?.registration !== 'invite-only' && (
            <Link
              to="/register"
              className="inline-flex min-h-11 items-center text-muted-foreground underline decoration-border underline-offset-4 transition-colors duration-150 hover:text-foreground hover:decoration-current"
            >
              Create an account
            </Link>
          )}
        </div>
      </form>
    </AuthLayout>
  );
}
