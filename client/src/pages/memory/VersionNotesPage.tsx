import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, History } from 'lucide-react';
import PageShell from '@client/src/components/memory/PageShell';
import { Badge } from '@client/src/components/ui/badge';
import { Card } from '@client/src/components/ui/card';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@client/src/components/ui/collapsible';
import { Markdown } from '@client/src/components/ui/markdown';
import { VERSION_NOTES } from '@client/src/version-notes';

const VersionNotesPage: React.FC = () => {
  const { t } = useTranslation('system');
  const [openVersion, setOpenVersion] = useState<string | null>(
    VERSION_NOTES[0]?.version ?? null,
  );

  return (
    <PageShell
      title={t('versionNotes.title')}
      description={t('versionNotes.description')}
      icon={History}
    >
      <div className="flex flex-col gap-4" data-ai-section-type="card-list">
        <p className="text-xs text-muted-foreground">
          {t('versionNotes.historicalNote')}
        </p>
        {VERSION_NOTES.map((note) => (
          <Collapsible
            key={note.version}
            open={openVersion === note.version}
            onOpenChange={(open: boolean) =>
              setOpenVersion(open ? note.version : null)
            }
          >
            <Card className="gap-0 py-0">
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  className="flex w-full items-start gap-4 p-4 text-left sm:items-center"
                  aria-label={t('versionNotes.expandAria', {
                    version: note.version,
                    title: note.title,
                  })}
                >
                  <span className="shrink-0 font-mono text-base font-semibold text-primary">
                    {note.version}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="flex flex-wrap items-baseline gap-x-3">
                      <span className="text-sm font-medium">{note.title}</span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {note.date}
                      </span>
                    </span>
                    <span className="flex flex-wrap gap-1.5">
                      {note.highlights.map((highlight: string) => (
                        <Badge
                          key={highlight}
                          variant="outline"
                          className="font-mono text-[11px] font-semibold"
                        >
                          {highlight}
                        </Badge>
                      ))}
                    </span>
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${
                      openVersion === note.version ? 'rotate-180' : ''
                    }`}
                    aria-hidden
                  />
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="border-t px-4 pb-5 pt-4 sm:px-6">
                  <Markdown className="text-sm">{note.content}</Markdown>
                </div>
              </CollapsibleContent>
            </Card>
          </Collapsible>
        ))}
      </div>
    </PageShell>
  );
};

export default VersionNotesPage;
