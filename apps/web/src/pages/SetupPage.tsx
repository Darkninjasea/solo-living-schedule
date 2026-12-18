import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { PASSWORD_MIN_LENGTH } from '@sls/shared';
import { setupOwnerSchema } from '@sls/validation';
import { Alert, Button, Field, Spinner, toast } from '@sls/ui';
import { TriangleAlert } from 'lucide-react';
import { useSetupOwner, useSetupStatus } from '../hooks/useAuth';
import { useFormErrors } from '../hooks/useFormErrors';
import { AuthLayout } from '../layouts/AuthLayout';
import { errorMessage } from '../services/api';

export function SetupPage() {
  const status = useSetupStatus();
  const setup = useSetupOwner();
  const navigate = useNavigate();
  const { errors, setErrors, validate, fromServer } = useFormErrors();
  const [formError, setFormError] = useState<string | null>(null);
  const [values, setValues] = useState({
    displayName: '',
    email: '',
    password: '',
    confirm: '',
    setupToken: '',
  });
  const tokenRequired = status.data?.setupTokenRequired ?? false;

  const update = (key: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setValues((v) => ({ ...v, [key]: e.target.value }));

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const parsed = validate(setupOwnerSchema, {
      displayName: values.displayName,
      email: values.email,
      password: values.password,
      ...(tokenRequired ? { setupToken: values.setupToken } : {}),
    });
    if (!parsed) return;
    if (values.password !== values.confirm) {
      setErrors({ confirm: 'Passwords do not match' });
      return;
    }
    setup.mutate(parsed, {
      onSuccess: (data) => {
        toast.success(`Welcome, ${data.user.displayName}. Your account is ready.`);
        navigate('/', { replace: true });
      },
      onError: (error) => {
        if (!fromServer(error)) setFormError(errorMessage(error));
      },
    });
  };

  return (
    <AuthLayout
      aside={
        <p className="mt-6 max-w-md text-lg leading-relaxed text-muted-foreground">
          One private place for your schedule, money, meals, sleep and home. It belongs to one
          owner: you.
        </p>
      }
    >
      <h1 className="font-display text-2xl font-semibold tracking-[-0.02em]">
        Create your owner account
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        This app has a single owner. Once you create your account, sign-up closes for good.
      </p>

      <form noValidate onSubmit={onSubmit} className="mt-7 flex flex-col gap-5">
        {formError && (
          <Alert variant="destructive">
            <TriangleAlert aria-hidden />
            <span>{formError}</span>
          </Alert>
        )}
        <Field
          id="displayName"
          label="Your name"
          autoComplete="name"
          value={values.displayName}
          onChange={update('displayName')}
          error={errors.displayName}
          hint="Used in greetings. You can change it later."
        />
        <Field
          id="email"
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={values.email}
          onChange={update('email')}
          error={errors.email}
        />
        <Field
          id="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          value={values.password}
          onChange={update('password')}
          error={errors.password}
          hint={`At least ${PASSWORD_MIN_LENGTH} characters. A short phrase is easier to remember and hard to guess.`}
        />
        <Field
          id="confirm"
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          value={values.confirm}
          onChange={update('confirm')}
          error={errors.confirm}
        />
        {tokenRequired && (
          <Field
            id="setupToken"
            label="Setup token"
            autoComplete="off"
            value={values.setupToken}
            onChange={update('setupToken')}
            error={errors.setupToken}
            hint="Set by whoever installed the server (SETUP_TOKEN in its .env file)."
          />
        )}
        <Button type="submit" size="lg" disabled={setup.isPending} className="mt-1">
          {setup.isPending ? <Spinner label="Creating account" /> : null}
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}
