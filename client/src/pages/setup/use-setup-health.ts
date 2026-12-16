import { useQuery } from '@tanstack/react-query';
import { getSetupHealth } from '@client/src/api/deploy-health';

export const useSetupHealth = () =>
  useQuery({
    queryKey: ['setup', 'health'],
    queryFn: getSetupHealth,
    // 形态判定不是瞬时故障，重试只会让托管形态多刷几次 404
    retry: false,
    staleTime: 0,
  });
