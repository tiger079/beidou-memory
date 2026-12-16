import { useEffect, useRef, useState } from 'react';
import { Lightbulb, AlertTriangle, BadgeCheck, BookOpen, Quote, FileText, Loader2 } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import PageShell from '@client/src/components/memory/PageShell';
import NetworkBadge from '@client/src/components/memory/NetworkBadge';
import ReflectRevisionPanel from '@client/src/components/memory/ReflectRevisionPanel';
import { useBanks } from '@client/src/components/memory/BankContext';
import { reflectMemory } from '@client/src/api/memory/core';
import { getContentRefFulltext } from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { Card, CardContent, CardHeader, CardTitle } from '@client/src/components/ui/card';
import { Textarea } from '@client/src/components/ui/textarea';
import { Label } from '@client/src/components/ui/label';
import { Switch } from '@client/src/components/ui/switch';
import { Button } from '@client/src/components/ui/button';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { Markdown } from '@client/src/components/ui/markdown';
import type { ReflectCitation, ReflectResult } from '@shared/api.interface';

type CitationFulltextState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'done'; fulltext: string };

const ReflectPage = () => {
  const { t } = useTranslation('reflect');
  const { selectedBankId } = useBanks();
  const [query, setQuery] = useState('');
  const [writeBack, setWriteBack] = useState(true);
  const [notify, setNotify] = useState(false);
  const [applyRevisions, setApplyRevisions] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ReflectResult | null>(null);
  const [revisionsApplied, setRevisionsApplied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [citationFulltexts, setCitationFulltexts] = useState<
    Map<string, CitationFulltextState>
  >(new Map());
  // 切库守卫：长请求（300s）在途时切库，旧库响应一律丢弃
  const bankIdRef = useRef(selectedBankId);

  useEffect(() => {
    bankIdRef.current = selectedBankId;
    setResult(null);
    setError(null);
    setRevisionsApplied(false);
    setCitationFulltexts(new Map());
    // 切库即作废在途请求的加载态，避免按钮永远停在「推理中…」
    setLoading(false);
  }, [selectedBankId]);

  const bankMissing = selectedBankId === '';
  const canSubmit = !bankMissing && query.trim() !== '' && !loading;

  const loadCitationFulltext = async (citation: ReflectCitation): Promise<void> => {
    if (citation.refId === undefined || citation.refId === null) return;
    const refId = citation.refId;
    const requestedBankId = selectedBankId;
    setCitationFulltexts((prev) => new Map(prev).set(citation.id, { phase: 'loading' }));
    try {
      const data = await getContentRefFulltext(refId, requestedBankId);
      if (requestedBankId !== bankIdRef.current) return;
      setCitationFulltexts((prev) =>
        new Map(prev).set(citation.id, {
          phase: 'done',
          fulltext: data.fulltext,
        }),
      );
    } catch (err: unknown) {
      if (requestedBankId !== bankIdRef.current) return;
      setCitationFulltexts((prev) =>
        new Map(prev).set(citation.id, {
          phase: 'error',
          message: getErrorMessage(err, t('fulltextError')),
        }),
      );
    }
  };

  const handleExecute = async () => {
    const requestedBankId = selectedBankId;
    // 发起请求（含结论写回）前用同一比对收口：库已切换则中止，不对旧库写回
    if (requestedBankId !== bankIdRef.current) return;
    setError(null);
    setResult(null);
    setRevisionsApplied(applyRevisions);
    setLoading(true);
    try {
      const data = await reflectMemory({
        bankId: requestedBankId,
        query: query.trim(),
        writeBack,
        notify,
        applyRevisions,
      });
      if (requestedBankId !== bankIdRef.current) return;
      setResult(data);
    } catch (err: unknown) {
      if (requestedBankId !== bankIdRef.current) return;
      const msg = getErrorMessage(err, t('errorHint'));
      setError(msg);
      toast.error(t('errorTitle'), { description: msg });
    } finally {
      if (requestedBankId === bankIdRef.current) {
        setLoading(false);
      }
    }
  };

  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      icon={Lightbulb}
    >
      <Card className="rounded-3xl">
        <CardHeader>
          <CardTitle className="text-base font-medium">{t('requestTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="reflect-query">{t('queryLabel')}</Label>
            <Textarea
              id="reflect-query"
              value={query}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setQuery(e.target.value)}
              placeholder={t('queryPlaceholder')}
              className="min-h-24"
            />
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <div className="flex items-center gap-3">
              <Switch
                id="reflect-write-back"
                checked={writeBack}
                onCheckedChange={(v: boolean) => setWriteBack(v)}
              />
              <Label htmlFor="reflect-write-back">{t('writeBackLabel')}</Label>
            </div>
            <div className="flex items-center gap-3">
              <Switch
                id="reflect-notify"
                checked={notify}
                onCheckedChange={(v: boolean) => setNotify(v)}
              />
              <Label htmlFor="reflect-notify">{t('notifyLabel')}</Label>
            </div>
            <div className="flex items-center gap-3">
              <Switch
                id="reflect-apply-revisions"
                checked={applyRevisions}
                onCheckedChange={(v: boolean) => setApplyRevisions(v)}
              />
              <Label htmlFor="reflect-apply-revisions">{t('applyRevisionsLabel')}</Label>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button
              onClick={() => void handleExecute()}
              disabled={!canSubmit}
              aria-label={t('executeAria')}
            >
              {loading ? t('running') : t('execute')}
            </Button>
            {bankMissing && (
              <span className="text-xs text-muted-foreground">{t('selectBankFirst')}</span>
            )}
          </div>
        </CardContent>
      </Card>

      {error && (
        <Card className="rounded-3xl border-destructive/40">
          <CardContent className="flex items-start gap-3 p-6">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
            <div>
              <p className="text-sm font-medium text-destructive">{t('errorTitle')}</p>
              <p className="mt-1 text-sm text-muted-foreground">{error}</p>
            </div>
          </CardContent>
        </Card>
      )}

      {loading && (
        <Card className="rounded-3xl">
          <CardContent className="flex flex-col gap-4 p-6">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-2 w-full" />
            <Skeleton className="h-12 w-full rounded-xl" />
          </CardContent>
        </Card>
      )}

      {!result && !loading && !error && (
        <Card className="rounded-3xl">
          <CardHeader>
            <CardTitle className="text-base font-medium">{t('traceTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="p-6 pt-0">
            <p className="text-sm text-muted-foreground">{t('emptyBody')}</p>
          </CardContent>
        </Card>
      )}

      {result && !loading && (
        <Card className="rounded-3xl">
          <CardHeader>
            <CardTitle className="text-base font-medium">{t('resultTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <Markdown className="text-sm">{result.answer}</Markdown>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                {t('confidence')}
              </span>
              <div className="flex items-center gap-3">
                <span className="font-mono text-2xl text-primary">
                  {(result.confidence * 100).toFixed(1)}%
                </span>
                <div
                  className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-label={t('confidence')}
                  aria-valuenow={Math.round(result.confidence * 100)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${Math.round(result.confidence * 100)}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <Quote className="h-3.5 w-3.5 text-primary" aria-hidden />
                {t('citationsTitle', { count: result.citations.length })}
              </div>
              {result.citations.length === 0 && (
                <p className="text-xs text-muted-foreground">{t('citationsEmpty')}</p>
              )}
              <div className="flex flex-col gap-2">
                {result.citations.map((c) => {
                  const fulltextState = citationFulltexts.get(c.id);
                  return (
                    <div
                      key={c.id}
                      className="flex flex-col gap-2 rounded-xl border bg-background/40 px-3 py-2"
                    >
                      <div className="flex items-start gap-2">
                        <NetworkBadge network={c.network} />
                        <p className="min-w-0 whitespace-pre-wrap text-sm">{c.content}</p>
                      </div>
                      {c.refId != null && (
                        <div className="flex flex-col gap-2 pl-2">
                          {fulltextState === undefined || fulltextState.phase === 'error' ? (
                            <Button
                              variant="outline"
                              size="sm"
                              className="self-start"
                              onClick={() => void loadCitationFulltext(c)}
                              aria-label={t('fulltextAria')}
                            >
                              <FileText aria-hidden />
                              {t('fulltextAction')}
                            </Button>
                          ) : null}
                          {fulltextState?.phase === 'loading' && (
                            <span className="flex items-center gap-2 text-xs text-muted-foreground">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                              {t('fulltextLoading')}
                            </span>
                          )}
                          {fulltextState?.phase === 'error' && (
                            <p role="alert" className="text-xs text-destructive">
                              {fulltextState.message}
                            </p>
                          )}
                          {fulltextState?.phase === 'done' && (
                            <div className="flex flex-col gap-1 rounded-lg border bg-muted/30 p-3">
                              <span className="font-mono text-xs text-muted-foreground">
                                {t('fulltextTitle')}
                              </span>
                              <p className="max-h-80 overflow-auto whitespace-pre-wrap break-words text-sm">
                                {fulltextState.fulltext}
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {result.writtenObservationId && (
              <div className="flex items-center gap-2 rounded-xl border bg-background/40 px-3 py-2">
                <BadgeCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                <BookOpen className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="text-sm">
                  <Trans
                    t={t}
                    ns="reflect"
                    i18nKey="writtenTo"
                    values={{ id: result.writtenObservationId.slice(0, 8) }}
                    components={{ code: <span className="font-mono text-primary" /> }}
                  />
                </span>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {result && !loading && (
        <ReflectRevisionPanel
          deltaOps={result.deltaOps}
          appliedOps={result.appliedOps}
          applyRevisions={revisionsApplied}
        />
      )}
    </PageShell>
  );
};

export default ReflectPage;
