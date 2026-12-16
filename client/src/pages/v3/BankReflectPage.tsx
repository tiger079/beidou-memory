import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  FileText,
  Lightbulb,
  Loader2,
  Quote,
  Sparkles,
} from 'lucide-react';
import PageShell from '@client/src/components/memory/PageShell';
import NetworkBadge from '@client/src/components/memory/NetworkBadge';
import { useBanks } from '@client/src/components/memory/BankContext';
import { reflectMemory } from '@client/src/api/memory/core';
import { getContentRefFulltext } from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import { Label } from '@client/src/components/ui/label';
import { Progress } from '@client/src/components/ui/progress';
import { Switch } from '@client/src/components/ui/switch';
import { Textarea } from '@client/src/components/ui/textarea';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { Markdown } from '@client/src/components/ui/markdown';
import type {
  ReflectCitation,
  ReflectDeltaOp,
  ReflectResult,
} from '@shared/api.interface';

const OP_LABELS: Record<ReflectDeltaOp['op'], string> = {
  invalidate_memory: '撤回记忆',
  revise_mental_model: '修订心智模型',
};

type FulltextState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'done'; fulltext: string };

const ResultSkeleton = () => (
  <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5" aria-busy="true">
    <Skeleton className="h-4 w-1/3" />
    <Skeleton className="h-24 w-full rounded-xl" />
    <Skeleton className="h-2 w-full" />
    <Skeleton className="h-16 w-full rounded-xl" />
  </div>
);

const EXAMPLE_QUESTIONS: string[] = [
  '本周出口防火墙相关的变更风险集中在哪？',
  'F1020 黑名单最近的处置口径有没有变化？',
  '哪些记忆支持双机热备切换时的判断？',
];

const BankReflectPage = () => {
  const { selectedBankId, selectedBank, loading: banksLoading } = useBanks();

  const [question, setQuestion] = useState('');
  const [writeBack, setWriteBack] = useState(false);
  const [applyRevisions, setApplyRevisions] = useState(false);

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ReflectResult | null>(null);
  const [revisionsApplied, setRevisionsApplied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fulltexts, setFulltexts] = useState<Map<string, FulltextState>>(new Map());

  // 切库守卫：长请求（300s）在途时切库，旧库响应一律丢弃
  const bankIdRef = useRef(selectedBankId);

  useEffect(() => {
    bankIdRef.current = selectedBankId;
    setResult(null);
    setRevisionsApplied(false);
    setError(null);
    setFulltexts(new Map());
    setLoading(false);
  }, [selectedBankId]);

  const bankMissing = selectedBankId === '';
  const canSubmit = !bankMissing && question.trim() !== '' && !loading;

  const handleFulltext = async (citation: ReflectCitation): Promise<void> => {
    const refId: string | null | undefined = citation.refId;
    if (refId === undefined || refId === null || refId === '') return;
    const requestedBankId = selectedBankId;
    setFulltexts((prev) => new Map(prev).set(citation.id, { phase: 'loading' }));
    try {
      const data = await getContentRefFulltext(refId, requestedBankId);
      if (requestedBankId !== bankIdRef.current) return;
      setFulltexts((prev) =>
        new Map(prev).set(citation.id, { phase: 'done', fulltext: data.fulltext }),
      );
    } catch (err: unknown) {
      if (requestedBankId !== bankIdRef.current) return;
      setFulltexts((prev) =>
        new Map(prev).set(citation.id, {
          phase: 'error',
          message: getErrorMessage(err, '取回原文失败'),
        }),
      );
    }
  };

  const handleExecute = async (): Promise<void> => {
    const requestedBankId = selectedBankId;
    if (requestedBankId === '' || question.trim() === '') return;
    if (requestedBankId !== bankIdRef.current) return;

    setError(null);
    setResult(null);
    setFulltexts(new Map());
    setRevisionsApplied(applyRevisions);
    setLoading(true);
    try {
      const data = await reflectMemory({
        bankId: requestedBankId,
        query: question.trim(),
        writeBack,
        applyRevisions,
      });
      if (requestedBankId !== bankIdRef.current) return;
      setResult(data);
    } catch (err: unknown) {
      if (requestedBankId !== bankIdRef.current) return;
      setError(getErrorMessage(err, '反思失败，请稍后重试'));
    } finally {
      if (requestedBankId === bankIdRef.current) {
        setLoading(false);
      }
    }
  };

  const hasEvidence: boolean = (result?.citations.length ?? 0) > 0;
  const confidencePercent: number = Math.round((result?.confidence ?? 0) * 100);

  return (
    <PageShell
      title="反思"
      description="基于相关记忆的深度推理结论 + 引用证据。"
      icon={Lightbulb}
    >
      {!banksLoading && bankMissing && (
        <div className="rounded-2xl border border-dashed border-border bg-card/40 px-4 py-3 text-sm text-muted-foreground">
          当前还没有可用的记忆库，先从顶部选择或创建记忆库。
        </div>
      )}

      <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-2">
          <Label htmlFor="reflect-question">问题</Label>
          <Textarea
            id="reflect-question"
            value={question}
            rows={3}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="例如：本周出口防火墙相关的变更风险集中在哪？"
            className="min-h-24"
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-3">
            <Switch
              id="reflect-write-back"
              checked={writeBack}
              onCheckedChange={(value: boolean) => setWriteBack(value)}
            />
            <Label htmlFor="reflect-write-back">写回观察</Label>
          </div>
          <div className="flex items-center gap-3">
            <Switch
              id="reflect-apply-revisions"
              checked={applyRevisions}
              onCheckedChange={(value: boolean) => setApplyRevisions(value)}
            />
            <Label htmlFor="reflect-apply-revisions">应用修订</Label>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            onClick={() => void handleExecute()}
            disabled={!canSubmit}
            aria-label="执行反思"
            className="gap-1.5"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Sparkles className="h-4 w-4" aria-hidden />
            )}
            {loading ? '推理中…' : '开始反思'}
          </Button>
          {result && !loading && (
            <span className="font-mono text-xs text-muted-foreground">
              {selectedBank?.name ?? ''}
            </span>
          )}
        </div>
      </section>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          <span className="flex min-w-0 items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
            <span className="min-w-0 break-words text-destructive">{error}</span>
          </span>
          <Button variant="outline" size="sm" onClick={() => void handleExecute()} disabled={loading}>
            重试
          </Button>
        </div>
      )}

      {loading && <ResultSkeleton />}

      {!loading && !result && !error && (
        <section className="rounded-2xl border border-dashed border-border bg-card p-5 sm:p-6">
          <h2 className="text-base font-medium text-foreground">还没有结论</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            写一个具体问题后点「开始反思」：这里会出现结论、置信度与引用证据。
          </p>

          <div className="mt-4">
            <p className="text-xs font-medium text-muted-foreground">示例问题</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {EXAMPLE_QUESTIONS.map((example: string) => (
                <Button
                  key={example}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-auto whitespace-normal py-2 text-left text-xs"
                  onClick={() => setQuestion(example)}
                >
                  {example}
                </Button>
              ))}
            </div>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
              <p className="text-xs font-medium text-foreground">会得到什么</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                一段带置信度的结论；有证据时，结论下面会列出引用记忆。
              </p>
            </div>
            <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
              <p className="text-xs font-medium text-foreground">引用与证据</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                每条引用带网络与原文；降级摘录可点开取回完整原文。
              </p>
            </div>
            <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
              <p className="text-xs font-medium text-foreground">可选写回</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                打开「写回观察」会新增一条观察；打开「应用修订」才会执行结构化修订。
              </p>
            </div>
          </div>

          <p className="mt-4 text-xs text-muted-foreground">
            反思是同步请求，服务端一次返回结论；界面不展示伪造的分步进度，只展示真实结果与引用。
          </p>
        </section>
      )}

      {!loading && result && (
        <div className="flex flex-col gap-4">
          {!hasEvidence && (
            <div className="flex items-start gap-2 rounded-2xl border border-warning/30 bg-warning/10 p-4 text-sm text-warning">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <div>
                <p className="font-medium">未召回证据，结论不可用</p>
                <p className="mt-1 text-xs leading-relaxed">
                  本次没有从记忆库里取到相关记忆，服务端未给出可用结论与置信度。
                  换个问法、确认记忆网络已有写入，或先在「检索调试」确认能召回相关内容。
                </p>
              </div>
            </div>
          )}

          {hasEvidence && (
            <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-medium text-foreground">结论</h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  {result.writtenObservationId && (
                    <Badge variant="outline" className="text-success" title={result.writtenObservationId}>
                      <BadgeCheck className="h-3 w-3" aria-hidden />
                      已写回观察
                    </Badge>
                  )}
                  <Badge variant="outline" className="text-muted-foreground">
                    引用 {result.citations.length} 条记忆
                  </Badge>
                </div>
              </div>

              <div className="mt-4 flex flex-col gap-2">
                <span className="text-xs font-medium text-muted-foreground">置信度</span>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-2xl font-semibold text-primary">
                    {(result.confidence * 100).toFixed(1)}%
                  </span>
                  <Progress
                    value={confidencePercent}
                    className="flex-1"
                    aria-label="置信度"
                    aria-valuenow={confidencePercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  />
                </div>
              </div>

              <Markdown className="mt-4 text-sm">{result.answer}</Markdown>

              {result.writtenObservationId && (
                <p className="mt-3 font-mono text-xs text-muted-foreground">
                  写回观察 id：{result.writtenObservationId.slice(0, 8)}
                </p>
              )}
            </section>
          )}

          {hasEvidence && (
            <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-medium text-foreground">
                  <Quote className="h-4 w-4 text-muted-foreground" aria-hidden />
                  引用证据
                  <span className="font-mono text-sm text-muted-foreground">
                    {result.citations.length}
                  </span>
                </h2>
                <span className="text-xs text-muted-foreground">降级摘录可点开查看完整原文</span>
              </div>

              <div className="mt-3 flex flex-col gap-2" data-ai-section-type="card-list">
                {result.citations.map((citation: ReflectCitation) => {
                  const state: FulltextState | undefined = fulltexts.get(citation.id);
                  return (
                    <div
                      key={citation.id}
                      className="flex flex-col gap-2 rounded-xl border border-border bg-background/40 px-3 py-2.5"
                    >
                      <div className="flex items-start gap-2">
                        <NetworkBadge network={citation.network} />
                        <p className="min-w-0 whitespace-pre-wrap break-words text-sm">
                          {citation.content}
                        </p>
                      </div>
                      {citation.refId != null && (
                        <div className="flex flex-col gap-2">
                          {state === undefined || state.phase === 'error' ? (
                            <Button
                              variant="outline"
                              size="sm"
                              className="self-start"
                              onClick={() => void handleFulltext(citation)}
                              aria-label="取回该条引用的完整原文"
                            >
                              <FileText aria-hidden />
                              取回完整原文
                            </Button>
                          ) : null}
                          {state?.phase === 'loading' && (
                            <span className="flex items-center gap-2 text-xs text-muted-foreground">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                              正在取回原文…
                            </span>
                          )}
                          {state?.phase === 'error' && (
                            <p role="alert" className="text-xs text-destructive">
                              {state.message}
                            </p>
                          )}
                          {state?.phase === 'done' && (
                            <div className="flex flex-col gap-1 rounded-xl border border-border bg-muted/20 p-3">
                              <span className="text-xs font-medium text-muted-foreground">
                                完整原文
                              </span>
                              <p className="max-h-80 overflow-auto whitespace-pre-wrap break-words text-sm">
                                {state.fulltext}
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {result.deltaOps.length > 0 && (
            <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-medium text-foreground">结构化修订</h2>
                <Badge
                  variant="outline"
                  className={result.appliedOps > 0 ? 'text-success' : 'text-muted-foreground'}
                >
                  {revisionsApplied
                    ? `提交时已开启应用修订 · 实际应用 ${result.appliedOps} 项`
                    : '提交时未开启应用修订 · 仅列出待应用操作'}
                </Badge>
              </div>

              <ul className="mt-3 flex flex-col divide-y divide-border">
                {result.deltaOps.map((op: ReflectDeltaOp, index: number) => (
                  <li key={`${op.op}-${index}`} className="flex flex-col gap-1 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="font-normal">
                        {OP_LABELS[op.op]}
                      </Badge>
                      <span className="font-mono text-xs text-muted-foreground">
                        {op.op === 'invalidate_memory'
                          ? `${op.network || 'network'} · ${op.targetId.slice(0, 8)}`
                          : `model · ${op.modelId.slice(0, 8)}`}
                      </span>
                    </div>
                    {op.reason !== '' && (
                      <p className="text-xs text-muted-foreground">{op.reason}</p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </PageShell>
  );
};

export default BankReflectPage;
