import { AlertTriangle, Equal, Ruler, ShieldAlert } from 'lucide-react';
import type { WizardDimsGuidance, WizardIssue } from '@shared/setup-wizard';
import WizardCopyButton from './WizardCopyButton';

interface WizardDimensionPanelProps {
  dbDims: number | null;
  modelDims: number | null;
  match: boolean | null;
  guidance: WizardDimsGuidance | null;
  guidanceText: string | null;
  banksCount: number | null;
  needsBootstrap: boolean;
  issues: WizardIssue[];
}

const DimTile: React.FC<{ label: string; value: string; tone: string }> = ({
  label,
  value,
  tone,
}) => (
  <div className="flex flex-col gap-1 rounded-2xl border border-border bg-secondary/30 p-3">
    <span className="font-mono text-xs text-muted-foreground">{label}</span>
    <span className={`font-mono text-lg font-semibold ${tone}`}>{value}</span>
  </div>
);

/**
 * 维度分流器。
 *
 * 两条文案由服务端 `dimsGuidanceTextOf()` 单点生成，前端只负责：
 * - guidance = rebuild-volume **且 banksCount = 0** → 给可复制的重建命令；
 * - guidance = migrate → 只展示迁移说明，**绝不出现 down -v**（会丢数据）；
 * - banksCount = null → 服务端已给「先确认是否有数据」的保守文案，不加命令。
 */
const WizardDimensionPanel: React.FC<WizardDimensionPanelProps> = ({
  dbDims,
  modelDims,
  match,
  guidance,
  guidanceText,
  banksCount,
  needsBootstrap,
  issues,
}) => {
  const rebuildCommand: string =
    `# 1) 改 deploy/docker/.env\nLLM_EMBED_DIMS=${String(modelDims ?? '')}\n` +
    '# 2) 重建数据卷（会清空本机 pgdata）\n' +
    'docker compose -f deploy/docker/docker-compose.yml down -v\n' +
    'docker compose -f deploy/docker/docker-compose.yml up -d';

  const otherIssues: WizardIssue[] = issues.filter(
    (item: WizardIssue): boolean => item.field !== 'dims',
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-3" data-ai-section-type="card-stat">
        <DimTile
          label="库列维度"
          value={dbDims === null ? '未知' : `${String(dbDims)} 维`}
          tone="text-foreground"
        />
        <DimTile
          label="模型输出"
          value={modelDims === null ? '未探测' : `${String(modelDims)} 维`}
          tone="text-foreground"
        />
        <div className="flex flex-col gap-1 rounded-2xl border border-border bg-secondary/30 p-3">
          <span className="font-mono text-xs text-muted-foreground">一致性</span>
          <span
            className={`inline-flex items-center gap-1.5 text-sm font-medium ${
              match === true
                ? 'text-success'
                : match === false
                  ? 'text-destructive'
                  : 'text-muted-foreground'
            }`}
          >
            {match === true ? (
              <Equal className="h-4 w-4" aria-hidden />
            ) : (
              <Ruler className="h-4 w-4" aria-hidden />
            )}
            {match === true ? '一致' : match === false ? '不一致' : '无法比对'}
          </span>
        </div>
      </div>

      {needsBootstrap ? (
        <p className="flex items-start gap-2 rounded-2xl border border-warning/30 bg-warning/10 p-3 text-xs leading-relaxed text-warning">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          库结构不完整（banks 表不存在）：先确认 db 容器 initdb 已成功，必要时重建数据卷；
          向导不会在执行期跑建库 DDL。
        </p>
      ) : null}

      {guidance !== null ? (
        <div className="flex flex-col gap-3 rounded-3xl border border-destructive/40 bg-destructive/5 p-4">
          <div className="flex items-center gap-2 text-sm font-medium text-destructive">
            <ShieldAlert className="h-4 w-4" aria-hidden />
            维度不一致：保存前必须先处理
          </div>
          <p className="whitespace-pre-line break-words text-sm leading-relaxed text-foreground/90">
            {guidanceText ?? '模型输出维度与库列维度不一致。'}
          </p>
          {guidance === 'rebuild-volume' && banksCount === 0 ? (
            <div className="flex flex-col gap-2 rounded-2xl border border-border bg-secondary/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-muted-foreground">
                  可复制命令（真正执行前请自行确认 .env 路径）
                </span>
                <WizardCopyButton text={rebuildCommand} label="复制命令" />
              </div>
              <pre className="overflow-x-auto whitespace-pre font-mono text-xs leading-relaxed text-foreground/90">
                {rebuildCommand}
              </pre>
            </div>
          ) : null}
          {guidance === 'rebuild-volume' && banksCount === null ? (
            <p className="font-mono text-xs text-muted-foreground">
              未拿到库内计数，因此**不给**重建命令；先按上方步骤确认 banks 是否为空。
            </p>
          ) : null}
          {guidance === 'migrate' ? (
            <p className="font-mono text-xs text-muted-foreground">
              库内已有 {String(banksCount ?? 0)} 个记忆库：不能重建数据卷，只能迁移列类型。
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {match === true
            ? '模型输出维度与库列一致，可以继续。'
            : match === null
              ? '缺少一侧维度，无法比对：保存时服务端会再探测一次模型维度并做闸门拦截。'
              : '请先修正维度问题。'}
        </p>
      )}

      {otherIssues.length > 0 ? (
        <ul className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-3">
          {otherIssues.map((issue: WizardIssue, index: number) => (
            <li
              key={`${issue.field}-${issue.code}-${String(index)}`}
              className={`text-xs leading-relaxed ${
                issue.level === 'error' ? 'text-destructive' : 'text-warning'
              }`}
            >
              · {issue.message}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};

export default WizardDimensionPanel;
