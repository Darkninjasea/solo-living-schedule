import { useQuery } from '@tanstack/react-query';
import type { AiStatusDTO } from '@sls/shared';
import { aiApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';

export function useAiStatus() {
  return useQuery({
    queryKey: queryKeys.aiStatus,
    queryFn: async () => (await aiApi.status()).status,
    staleTime: 60_000,
  });
}

/** An AI is available here and the owner has turned AI features on. */
export const aiReady = (s: AiStatusDTO | undefined) => Boolean(s?.available && s.enabled);
