/** 六步向导的元信息（纯常量，页面与进度条共用） */
export interface WizardStepMeta {
  id: string;
  title: string;
  summary: string;
}

export const WIZARD_STEPS: WizardStepMeta[] = [
  { id: 'env', title: '环境', summary: '服务地址与密钥' },
  { id: 'models', title: '模型', summary: '对话与嵌入模型' },
  { id: 'dims', title: '维度', summary: '与库列一致性' },
  { id: 'accounts', title: '账号', summary: '控制台登录' },
  { id: 'options', title: '可选项', summary: '向导不写的配置' },
  { id: 'confirm', title: '确认', summary: '落盘前检查' },
];

export const WIZARD_STEP_COUNT = WIZARD_STEPS.length;

export const WIZARD_CONFIRM_COMMAND = 'docker compose restart app';
