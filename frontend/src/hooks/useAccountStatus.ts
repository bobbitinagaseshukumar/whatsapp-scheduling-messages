import { useQuery } from '@tanstack/react-query';
import { authService } from '../services/authService';

export function useAccountStatus(enabled = true) {
  return useQuery({
    queryKey: ['auth-account-status'],
    queryFn: () => authService.getAccountStatus(),
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  });
}
