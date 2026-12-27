import { useState } from 'react';
import { FlaskConical, Plus } from 'lucide-react';
import type { EvolutionAblationCard } from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import { Button } from '@client/src/components/ui/button';
import AblationSection from './evolution/AblationSection';
import TrialList from './evolution/TrialList';
import RegisterTrialDialog, {
  type EvolutionRegisterPreset,
} from './evolution/RegisterTrialDialog';

const DESCRIPTION: string =
  '技能卡的可验证自我进化闭环：先预注册（基线/候选快照、预测与回滚阈值），经确定性回放与消融裁决后接受或拒绝；接受后的试验若 η 跌幅或通过率触发阈值会自动回滚；人工技能卡与 pinned 属于红线保护，不参与自动演化。';

const BankEvolutionPage = () => {
  const { selectedBankId: bankId, loading: banksLoading } = useBanks();
  const [registerOpen, setRegisterOpen] = useState<boolean>(false);
  const [registerPreset, setRegisterPreset] =
    useState<EvolutionRegisterPreset | null>(null);

  const openRegisterForCard = (card: EvolutionAblationCard): void => {
    setRegisterPreset({
      cardId: card.skillCardId,
      name: card.name,
      action: 'archive',
    });
    setRegisterOpen(true);
  };

  const openBlankRegister = (): void => {
    setRegisterPreset(null);
    setRegisterOpen(true);
  };

  if (!banksLoading && bankId === '') {
    return (
      <PageShell title="进化账本" description={DESCRIPTION} icon={FlaskConical}>
        <div className="rounded-2xl border border-dashed border-border bg-card/40 p-8 text-sm text-muted-foreground">
          暂无记忆库：请先在页面顶部的记忆库选择器里选一个库。
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell
      title="进化账本"
      description={DESCRIPTION}
      icon={FlaskConical}
      actions={
        <Button
          size="sm"
          onClick={openBlankRegister}
          disabled={bankId === ''}
        >
          <Plus aria-hidden />
          新建预注册试验
        </Button>
      }
    >
      <AblationSection bankId={bankId} onRetire={openRegisterForCard} />
      <TrialList bankId={bankId} />
      <RegisterTrialDialog
        bankId={bankId}
        open={registerOpen}
        onOpenChange={setRegisterOpen}
        preset={registerPreset}
      />
    </PageShell>
  );
};

export default BankEvolutionPage;
