import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DashboardLayoutItem, DashboardResponse } from '@sls/shared';
import { toast } from '@sls/ui';
import { errorMessage } from '../../services/api';
import { dashboardApi, settingsApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';

export function useDashboard() {
  return useQuery({
    queryKey: queryKeys.dashboard,
    queryFn: dashboardApi.get,
    refetchInterval: 60_000,
  });
}

const layoutMutationKey = ['dashboard-layout'];

/** Saves the layout optimistically; rolls back and explains if the server rejects it. */
export function useSaveLayout() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: layoutMutationKey,
    mutationFn: (layout: DashboardLayoutItem[]) => settingsApi.saveLayout(layout),
    onMutate: async (layout) => {
      await qc.cancelQueries({ queryKey: queryKeys.dashboard });
      const previous = qc.getQueryData<DashboardResponse>(queryKeys.dashboard);
      if (previous)
        qc.setQueryData<DashboardResponse>(queryKeys.dashboard, { ...previous, layout });
      return { previous };
    },
    onError: (error, _layout, context) => {
      if (context?.previous) qc.setQueryData(queryKeys.dashboard, context.previous);
      toast.error("Your layout wasn't saved", { description: errorMessage(error) });
    },
    onSettled: () => {
      // Refetch once the last queued change has landed (newly shown widgets need their data).
      if (qc.isMutating({ mutationKey: layoutMutationKey }) <= 1) {
        void qc.invalidateQueries({ queryKey: queryKeys.dashboard });
      }
    },
  });
}

export function useResetLayout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => settingsApi.resetLayout(),
    onSuccess: () => toast.success('Dashboard layout reset'),
    onError: (error) =>
      toast.error("The layout wasn't reset", { description: errorMessage(error) }),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.dashboard }),
  });
}
