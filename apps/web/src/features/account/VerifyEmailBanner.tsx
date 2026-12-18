import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { MailWarning, X } from 'lucide-react';
import { Alert, Button, toast } from '@sls/ui';
import { useMe } from '../../hooks/useAuth';
import { errorMessage } from '../../services/api';
import { authApi } from '../../services/endpoints';
import { IS_CLAUDE } from '../../services/platform';

const DISMISSED = 'sls.verifyBannerDismissed';

/** Asks once per visit to confirm the email address, with a "send again" button. */
export function VerifyEmailBanner() {
  const me = useMe();
  const [hidden, setHidden] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISSED) === '1';
    } catch {
      return false;
    }
  });
  const resend = useMutation({
    mutationFn: authApi.resendVerification,
    onSuccess: (r) => toast.success(r.message),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const user = me.data?.user;
  if (IS_CLAUDE || !user || user.emailVerified || hidden || me.data?.space !== 'personal')
    return null;

  return (
    <Alert variant="warning" className="mb-5">
      <MailWarning aria-hidden />
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span>
          Please confirm <span className="font-medium">{user.email}</span>, so you can reset your
          password by email. We sent you a link.
        </span>
        <span className="flex items-center gap-1">
          <Button
            size="sm"
            variant="outline"
            disabled={resend.isPending}
            onClick={() => resend.mutate()}
          >
            Send it again
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Hide until next time"
            onClick={() => {
              setHidden(true);
              try {
                sessionStorage.setItem(DISMISSED, '1');
              } catch {
                /* ignore */
              }
            }}
          >
            <X aria-hidden />
          </Button>
        </span>
      </div>
    </Alert>
  );
}
