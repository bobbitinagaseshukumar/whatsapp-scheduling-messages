import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../api/client';
import type { ApiHealthPayload } from '../types/common';

export function useApiHealth() {
  return useQuery({
    queryKey: ['api-health'],
    queryFn: async () => {
      const response = await apiRequest<ApiHealthPayload>('/health');
      return response.data;
    },
    retry: 1,
    staleTime: 30_000,
  });
}
