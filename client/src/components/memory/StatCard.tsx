import { Card, CardContent } from '@client/src/components/ui/card';

interface StatCardProps {
  label: string;
  value: number | string;
  hint?: string;
  /** 数值青蓝点睛 */
  accent?: boolean;
}

const StatCard = ({ label, value, hint, accent }: StatCardProps) => (
  <Card data-ai-section-type="card-stat" className="rounded-3xl">
    <CardContent className="flex flex-col gap-1 p-6">
      <span className="text-xs font-medium text-muted-foreground">
        {label}
      </span>
      <span
        className={`font-mono text-3xl tracking-tight ${accent ? 'text-[var(--bd-accent-soft)]' : 'text-foreground'}`}
      >
        {value}
      </span>
      {hint && (
        <span className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          {hint.split(/[，,]/u).map((part: string) => (
            <span key={part} className="whitespace-nowrap">
              {part}
            </span>
          ))}
        </span>
      )}
    </CardContent>
  </Card>
);

export default StatCard;
