import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { LockKeyhole, TriangleAlert } from 'lucide-react';
import { loginSchema } from '@sls/validation';
import { Alert, Button, Field, Spinner } from '@sls/ui';
import { useLogin, useSetupStatus } from '../hooks/useAuth';
import { useFormErrors } from '../hooks/useFormErrors';
import { AuthLayout } from '../layouts/AuthLayout';
import { ApiError, errorMessage } from '../services/api';
import { postLoginPath } from '../services/navigation';

export function LoginPage() {
  const login = useLogin();
  const navigate = useNavigate();
  const location = useLocation();
  const { errors, validate } = useFormErrors();
  const [values, setValues] = useState({ identifier: '', password: '' });
  const status = useSetupStatus();
  const [formError, setFormError] = useState<{ message: string; locked: boolean } | null>(null);

  const destination = postLoginPath(location.state);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const parsed = validate(loginSchema, values);
    if (!parsed) return;
    login.mutate(parsed, {
      onSuccess: () => navigate(destination, { replace: true }),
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
    <AuthLayout>
      <h1 className="font-display text-2xl font-semibold tracking-[-0.02em]">Sign in</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Welcome back. Pick up where you left off.
      </p>

      <form noValidate onSubmit={onSubmit} className="mt-7 flex flex-col gap-5">
        {formError && (
          <Alert variant={formError.locked ? 'warning' : 'destructive'}>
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
          {login.isPending ? <Spinner label="Signing in" /> : null}
          Sign in
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <Link to="/forgot-password" className="text-primary hover:underline">
            Forgot your password?
          </Link>
          {status.data?.registration !== 'invite-only' && (
            <Link to="/register" className="text-primary hover:underline">
              Create an account
            </Link>
          )}
        </div>
      </form>
    </AuthLayout>
  );
}
