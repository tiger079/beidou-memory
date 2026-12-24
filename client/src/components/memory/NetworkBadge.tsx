import { useTranslation } from 'react-i18next';
import { Badge } from '@client/src/components/ui/badge';
import type { MemoryNetworkType } from '@shared/api.interface';

const NETWORK_KEYS: Record<MemoryNetworkType, string> = {
  world_fact: 'network.worldFact',
  experience: 'network.experience',
  observation: 'network.observation',
  mental_model: 'network.mentalModel',
};

const NetworkBadge = ({ network }: { network: MemoryNetworkType }) => {
  const { t } = useTranslation('common');
  return (
    <Badge variant="outline" className="font-mono text-[11px]">
      {t(NETWORK_KEYS[network])}
    </Badge>
  );
};

export default NetworkBadge;
