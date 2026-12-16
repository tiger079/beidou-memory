import { useTranslation } from 'react-i18next';
import { Badge } from '@client/src/components/ui/badge';
import { SPEAKERS, isSpeaker, type Speaker } from '@shared/api.interface';

interface SpeakerBadgeProps {
  speaker?: Speaker | null;
  className?: string;
}

/**
 * 说话人徽标（v1.94.0）：记忆是谁说的，直接标在正文前。
 * 未标注（老数据）不渲染任何占位——空着比写「未知」更诚实。
 */
export const SpeakerBadge = ({ speaker, className }: SpeakerBadgeProps) => {
  const { t } = useTranslation(['common']);
  if (speaker === null || speaker === undefined || !isSpeaker(speaker)) {
    return null;
  }
  const tone: Record<Speaker, string> = {
    user: 'border-transparent bg-primary/15 text-primary',
    assistant: 'border-transparent bg-accent/15 text-accent-foreground',
    system: 'border-transparent bg-muted text-muted-foreground',
    tool: 'border-transparent bg-muted text-foreground/80',
    external: 'border-transparent bg-warning/15 text-warning',
  };
  return (
    <Badge
      variant="outline"
      className={`shrink-0 text-[11px] ${tone[speaker]} ${className ?? ''}`}
      title={t('common:speaker.label')}
    >
      {t(`common:speaker.${speaker}`)}
    </Badge>
  );
};

/** 筛选器的选项（全部 + 五值），顺序与 SPEAKERS 一致 */
export const SPEAKER_FILTER_OPTIONS = SPEAKERS;
