/** 六步向导的元信息（纯常量，页面与进度条共用） */
export interface WizardStepMeta {
  id: string;
  titleKey: string;
  summaryKey: string;
}

export const WIZARD_STEPS: WizardStepMeta[] = [
  { id: 'env', titleKey: 'steps.env.title', summaryKey: 'steps.env.summary' },
  { id: 'models', titleKey: 'steps.models.title', summaryKey: 'steps.models.summary' },
  { id: 'dims', titleKey: 'steps.dims.title', summaryKey: 'steps.dims.summary' },
  {
    id: 'accounts',
    titleKey: 'steps.accounts.title',
    summaryKey: 'steps.accounts.summary',
  },
  { id: 'options', titleKey: 'steps.options.title', summaryKey: 'steps.options.summary' },
  { id: 'confirm', titleKey: 'steps.confirm.title', summaryKey: 'steps.confirm.summary' },
];

export const WIZARD_STEP_COUNT = WIZARD_STEPS.length;

export const WIZARD_CONFIRM_COMMAND = 'docker compose restart app';
