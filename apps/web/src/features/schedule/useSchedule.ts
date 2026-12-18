import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { categoriesApi, schedulesApi, settingsApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';

export function useOccurrences(start: string, end: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.occurrences(start, end),
    queryFn: () => schedulesApi.occurrences(start, end),
    placeholderData: (previous) => previous,
    enabled,
  });
}

export function useCategories() {
  return useQuery({
    queryKey: queryKeys.categories,
    queryFn: async () => (await categoriesApi.list()).items,
    staleTime: Infinity,
  });
}

export function useSettings() {
  return useQuery({
    queryKey: queryKeys.settings,
    queryFn: settingsApi.get,
    staleTime: 5 * 60_000,
  });
}

export function useWeekStartsOn(): 0 | 1 {
  return useSettings().data?.settings.weekStartsOn ?? 1;
}

/**
 * The week start comes from settings. Until they load, the calendar holds off
 * drawing rather than showing a Monday week that then jumps. If settings fail
 * to load, it falls back to Monday so the calendar still works.
 */
export function useWeekStart(): { weekStartsOn: 0 | 1; ready: boolean } {
  const settings = useSettings();
  return {
    weekStartsOn: settings.data?.settings.weekStartsOn ?? 1,
    ready: settings.data !== undefined || settings.isError,
  };
}

/** Everything that shows schedule data must refresh after a change. */
export function refreshScheduleData(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: queryKeys.occurrencesAll });
  void qc.invalidateQueries({ queryKey: queryKeys.dashboard });
  void qc.invalidateQueries({ queryKey: queryKeys.commandCenter });
}

export function useRefreshSchedule() {
  const qc = useQueryClient();
  return () => refreshScheduleData(qc);
}
