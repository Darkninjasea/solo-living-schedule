import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, HeartHandshake, TriangleAlert, UserRound } from 'lucide-react';
import type { WorkspaceType } from '@sls/shared';
import { Alert, Button, Skeleton, Spinner, cn } from '@sls/ui';
import { AvatarPicker } from '../features/account/AvatarPicker';
import { InviteForm } from '../features/partner/settings';
import { useMe } from '../hooks/useAuth';
import { AuthLayout } from '../layouts/AuthLayout';
import { errorMessage } from '../services/api';
import { authApi, workspaceApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';

type Step = 'profile' | 'mode' | 'invite';
const STEPS: Step[] = ['profile', 'mode', 'invite'];

/** After sign-up: a photo, Solo or Partner mode, and (for Partner mode) the invitation. */
export function OnboardingPage() {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>('profile');
  const [mode, setMode] = useState<WorkspaceType>('SOLO');

  const finishSetup = useMutation({
    mutationFn: (m: WorkspaceType) => authApi.completeSetup({ mode: m }),
    onSuccess: async (_d, m) => {
      await qc.invalidateQueries({ queryKey: queryKeys.me });
      if (m === 'PARTNER') setStep('invite');
      else navigate('/', { replace: true });
    },
  });
  const ws = useQuery({
    queryKey: queryKeys.workspace,
    queryFn: workspaceApi.get,
    enabled: step === 'invite',
  });

  const user = me.data?.user;
  if (!user) return null;
  // Already set up (for example, the wizard was finished in another tab): nothing to do here.
  if (user.setupCompleted && step === 'profile') return <Navigate to="/" replace />;
  const index = STEPS.indexOf(step);

  return (
    <AuthLayout>
      <ol aria-label="Setup steps" className="mb-6 flex items-center gap-2">
        {STEPS.map((s, i) => (
          <li
            key={s}
            aria-current={s === step ? 'step' : undefined}
            className={cn(
              'h-1.5 flex-1 rounded-full transition-colors',
              i <= index ? 'bg-primary' : 'bg-[rgb(156_175_196/0.18)]',
              s === 'invite' && mode === 'SOLO' && 'opacity-30',
            )}
          >
            <span className="sr-only">
              Step {i + 1}: {s === 'profile' ? 'photo' : s === 'mode' ? 'mode' : 'invite'}
            </span>
          </li>
        ))}
      </ol>

      {step === 'profile' && (
        <>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.02em]">
            Welcome, {user.displayName.split(' ')[0]}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Add a profile photo if you like. A partner will see it next to what you add.
          </p>
          <div className="mt-7">
            <AvatarPicker name={user.displayName} url={user.avatarUrl} />
          </div>
          <div className="mt-8 flex justify-end gap-2">
            <Button size="lg" onClick={() => setStep('mode')}>
              {user.avatarUrl ? 'Continue' : 'Skip for now'}{' '}
              <ArrowRight aria-hidden className="size-4" />
            </Button>
          </div>
        </>
      )}

      {step === 'mode' && (
        <>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.02em]">
            How will you use it?
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            You can change this later in Settings.
          </p>
          <div role="radiogroup" aria-label="Workspace type" className="mt-6 flex flex-col gap-3">
            <ModeCard
              selected={mode === 'SOLO'}
              onSelect={() => setMode('SOLO')}
              icon={UserRound}
              title="Solo mode"
              body="Just me. Everything stays private. I can invite a partner any time."
            />
            <ModeCard
              selected={mode === 'PARTNER'}
              onSelect={() => setMode('PARTNER')}
              icon={HeartHandshake}
              title="Partner mode"
              body="Me and one other person. We each keep our own account and private records, and they help with what I allow."
            />
          </div>
          {finishSetup.isError && (
            <Alert variant="destructive" className="mt-5">
              <TriangleAlert aria-hidden />
              <span>{errorMessage(finishSetup.error)}</span>
            </Alert>
          )}
          <div className="mt-8 flex justify-between gap-2">
            <Button variant="ghost" onClick={() => setStep('profile')}>
              Back
            </Button>
            <Button
              size="lg"
              disabled={finishSetup.isPending}
              onClick={() => finishSetup.mutate(mode)}
            >
              {finishSetup.isPending ? <Spinner label="Saving" /> : null}
              {mode === 'SOLO' ? 'Start in Solo mode' : 'Continue'}
              {mode === 'PARTNER' && <ArrowRight aria-hidden className="size-4" />}
            </Button>
          </div>
        </>
      )}

      {step === 'invite' && (
        <>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.02em]">
            Invite your partner
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            They’ll create their own account (or sign in to theirs) and accept. Your workspace works
            while you wait. Choose what they can do in Settings → Partner.
          </p>
          <div className="mt-6">
            {ws.data ? (
              <InviteForm
                data={ws.data}
                onChange={(d) => qc.setQueryData(queryKeys.workspace, d)}
              />
            ) : (
              <Skeleton className="h-32" />
            )}
          </div>
          <div className="mt-8 flex justify-end">
            <Button size="lg" onClick={() => navigate('/', { replace: true })}>
              <Check aria-hidden className="size-4" /> Go to my dashboard
            </Button>
          </div>
        </>
      )}
    </AuthLayout>
  );
}

function ModeCard({
  selected,
  onSelect,
  icon: Icon,
  title,
  body,
}: {
  selected: boolean;
  onSelect: () => void;
  icon: typeof UserRound;
  title: string;
  body: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'glass relative flex cursor-pointer items-start gap-4 overflow-hidden rounded-panel p-5 text-left transition-[border-color,transform,opacity] duration-(--duration-base) ease-out-soft active:scale-[0.99]',
        selected ? 'border-primary/70' : 'opacity-80 hover:border-primary/40 hover:opacity-100',
      )}
    >
      {/* The light moves to the mode you pick. */}
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-0 bg-[radial-gradient(22rem_14rem_at_12%_0%,rgb(101_217_255/0.2),transparent_70%)] transition-[opacity,transform] duration-(--duration-panel) ease-out-soft',
          selected ? 'opacity-100' : '-translate-x-8 opacity-0',
        )}
      />
      <span
        aria-hidden
        className={cn(
          'icon-chip relative grid size-12 shrink-0 place-items-center rounded-panel transition-transform duration-(--duration-panel) ease-spring',
          selected && 'scale-110',
        )}
      >
        <Icon className="size-6" />
      </span>
      <span className="relative flex-1">
        <span className="block font-display text-lg font-semibold tracking-[-0.02em]">{title}</span>
        <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{body}</span>
      </span>
      <span
        aria-hidden
        className={cn(
          'relative mt-1 grid size-6 shrink-0 place-items-center rounded-full border transition-colors duration-(--duration-micro)',
          selected ? 'border-primary bg-primary text-primary-foreground' : 'border-input',
        )}
      >
        {selected && <Check className="size-3.5 animate-check-in" strokeWidth={3} />}
      </span>
    </button>
  );
}
