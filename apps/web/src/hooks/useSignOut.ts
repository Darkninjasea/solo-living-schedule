import { useNavigate } from 'react-router';
import { toast } from '@sls/ui';
import { useLogout } from './useAuth';

export function useSignOut() {
  const logout = useLogout();
  const navigate = useNavigate();
  return {
    pending: logout.isPending,
    signOut: () =>
      logout.mutate(undefined, {
        onSuccess: () => toast.success('Signed out'),
        onSettled: () => navigate('/welcome', { replace: true }),
      }),
  };
}
