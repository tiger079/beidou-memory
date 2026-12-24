import { GitMerge } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@client/src/components/ui/tabs';
import EntityMergePendingTab from './EntityMergePendingTab';
import EntityMergeDecisionsTab from './EntityMergeDecisionsTab';

const EntityMergePage = () => {
  const { t } = useTranslation('entityMerge');
  const { selectedBankId } = useBanks();

  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      icon={GitMerge}
    >
      <Tabs defaultValue="pending" className="flex flex-col gap-4">
        <TabsList className="w-fit">
          <TabsTrigger value="pending">{t('tabs.pending')}</TabsTrigger>
          <TabsTrigger value="decisions">{t('tabs.decisions')}</TabsTrigger>
        </TabsList>
        <TabsContent value="pending" className="flex flex-col gap-4">
          <EntityMergePendingTab bankId={selectedBankId} />
        </TabsContent>
        <TabsContent value="decisions" className="flex flex-col gap-4">
          <EntityMergeDecisionsTab bankId={selectedBankId} />
        </TabsContent>
      </Tabs>
    </PageShell>
  );
};

export default EntityMergePage;
