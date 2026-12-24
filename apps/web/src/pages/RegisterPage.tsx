import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, TriangleAlert, UserRoundPlus } from 'lucide-react';
import {
  CURRENCY_LABELS,
  SUPPORTED_CURRENCIES,
  SUPPORTED_TIMEZONES,
  TIMEZONE_LABELS,
  type MeResponse,
} from '@sls/shared';
import { registerSchema, type RegisterInput } from '@sls/validation';
import { Alert, Button, Field, Label, Select, Spinner } from '@sls/ui';
import { useApplySignIn } from '../features/account/session';
import { useSetupStatus } from '../hooks/useAuth';
import { useFormErrors } from '../hooks/useFormErrors';
import { AuthLayout } from '../layouts/AuthLayout';
import { errorMessage } from '../services/api';
import { authApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';

const EMPTY = {
  displayName: '',
  username: '',
  email: '',
  password: '',
  confirmPassword: '',
  dateOfBirth: '',
  timezone: 'Asia/Manila',
  currency: 'PHP',
  setupToken: '',
};

/** Create an account: the first one on a server becomes its administrator. */
export function RegisterPage() {
  const status = useSetupStatus();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const apply = useApplySignIn();
  const { errors, validate, fromServer } = useFormErrors();
  const [values, setValues] = useState(EMPTY);
  const [formError, setFormError] = useState<string | null>(null);
  const first = status.data?.setupRequired ?? false;
  const tokenRequired = first && (status.data?.setupTokenRequired ?? false);
  const closed = !first && status.data?.registration === 'invite-only';

  const register = useMutation({
    mutationFn: (input: RegisterInput) => authApi.register(input),
    onSuccess: (data: MeResponse) => {
      apply(data);
      void qc.invalidateQueries({ queryKey: queryKeys.setupStatus });
      navigate('/onboarding', { replace: true });
    },
    onError: (error) => {
      if (!fromServer(error)) setFormError(errorMessage(error));
    },
  });

  const update =
    (key: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setValues((v) => ({ ...v, [key]: e.target.value }));

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const parsed = validate(registerSchema, {
      displayName: values.displayName,
      username: values.username,
      email: values.email,
      password: values.password,
      confirmPassword: values.confirmPassword,
      dateOfBirth: values.dateOfBirth || null,
      timezone: values.timezone,
      currency: values.currency,
      ...(tokenRequired ? { setupToken: values.setupToken } : {}),
    });
    if (parsed) register.mutate(parsed);
  };

  if (closed) {
    return (
      <AuthLayout>
        <h1 className="font-display text-2xl font-semibold tracking-[-0.02em]">
          Accounts here are by invitation
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          This server only creates accounts for people with a partner invitation. Ask your partner
          for their invitation link and open it to sign up.
        </p>
        <Link to="/login" className="mt-6 inline-block text-sm text-primary hover:underline">
          I already have an account
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout phase={register.isPending ? 'waiting' : formError ? 'refused' : 'idle'}>
      <span className="icon-chip grid place-items-center rounded-control mb-5 size-12" aria-hidden>
        <UserRoundPlus className="size-5" />
      </span>
      <h1 className="font-display text-2xl font-semibold tracking-[-0.02em]">
        {first ? 'Create the first account' : 'Create your account'}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        {first
          ? 'This is a new server. The first account also looks after it: backups and restores.'
          : 'Your own private space. Next, you’ll choose Solo mode or invite a partner.'}
      </p>

      <form noValidate onSubmit={onSubmit} className="mt-7 flex flex-col gap-5">
        {formError && (
          <Alert variant="destructive">
            <TriangleAlert aria-hidden />
            <span>{formError}</span>
          </Alert>
        )}
        <Field
          id="reg-name"
          label="Full name"
          autoComplete="name"
          autoFocus
          value={values.displayName}
          onChange={update('displayName')}
          error={errors.displayName}
        />
        <Field
          id="reg-username"
          label="Username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          hint="3–30 letters, numbers, dots or underscores. You can sign in with it."
          value={values.username}
          onChange={update('username')}
          error={errors.username}
        />
        <Field
          id="reg-email"
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={values.email}
          onChange={update('email')}
          error={errors.email}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            id="reg-password"
            label="Password"
            type="password"
            autoComplete="new-password"
            hint="At least 12 characters. A few words together work well."
            value={values.password}
            onChange={update('password')}
            error={errors.password}
          />
          <Field
            id="reg-confirm"
            label="Confirm password"
            type="password"
            autoComplete="new-password"
            value={values.confirmPassword}
            onChange={update('confirmPassword')}
            error={errors.confirmPassword}
          />
        </div>
        <Field
          id="reg-dob"
          label="Date of birth (optional)"
          type="date"
          autoComplete="bday"
          max={new Date().toISOString().slice(0, 10)}
          value={values.dateOfBirth}
          onChange={update('dateOfBirth')}
          error={errors.dateOfBirth}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="reg-tz">Time zone</Label>
            <Select id="reg-tz" value={values.timezone} onChange={update('timezone')}>
              {SUPPORTED_TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {TIMEZONE_LABELS[tz]}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="reg-currency">Currency</Label>
            <Select id="reg-currency" value={values.currency} onChange={update('currency')}>
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {CURRENCY_LABELS[c]}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <p className="-mt-2 text-xs text-muted-foreground">
          The app calculates in Manila time and pesos for now; more choices will come.
        </p>
        {tokenRequired && (
          <Field
            id="reg-token"
            label="Setup token"
            hint="Set by whoever installed this server (SETUP_TOKEN)."
            value={values.setupToken}
            onChange={update('setupToken')}
            error={errors.setupToken}
          />
        )}
        <p className="text-xs leading-relaxed text-muted-foreground">
          By creating an account you agree that this app stores what you enter, as described in the{' '}
          <Link to="/privacy" className="text-primary hover:underline">
            privacy notice
          </Link>
          .
        </p>
        <Button type="submit" size="lg" disabled={register.isPending} className="mt-1">
          {register.isPending ? <Spinner label="Creating your account" /> : null}
          Create account
        </Button>
        <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
          <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
          Your password is stored only as a strong one-way hash. Your records stay private unless
          you choose to share them with a partner.
        </p>
        {!first && (
          <p className="text-sm text-muted-foreground">
            Already have an account?{' '}
            <Link to="/login" className="text-primary hover:underline">
              Sign in
            </Link>
          </p>
        )}
      </form>
    </AuthLayout>
  );
}
