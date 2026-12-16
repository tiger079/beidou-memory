import { useState } from 'react';
import dayjs from 'dayjs';
import type { DateRange } from 'react-day-picker';
import { CalendarDays, X } from 'lucide-react';
import {
  API_CHANNELS,
  API_CHANNEL_LABELS,
  type ApiChannel,
} from '@shared/api.interface';
import { Button } from '@client/src/components/ui/button';
import { Calendar } from '@client/src/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@client/src/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';

/**
 * 写入审计的两个筛选件（v1.93.0）：时间窗与通道。
 *
 * 两个审计页共用同一份实现，只负责取值与展示；请求参数由页面自己拼
 * （`listAudit` 支持 from/to/channel，channel 缺省不发）。日期只取自然日：
 * 起点取当天 00:00:00.000、终点取当天 23:59:59.999，再转 ISO 字符串。
 */

export interface DateRangeValue {
  from?: Date;
  to?: Date;
}

/** 通道筛选值：'all' 表示不带该参数 */
export type AuditChannelValue = ApiChannel | 'all';

export interface AuditChannelOption {
  value: AuditChannelValue;
  label: string;
}

/** 通道选项从 shared 常量派生，避免页面各写一份取值 */
export const AUDIT_CHANNEL_OPTIONS: AuditChannelOption[] = [
  { value: 'all', label: '全部通道' },
  ...API_CHANNELS.map((value: ApiChannel): AuditChannelOption => ({
    value,
    label: API_CHANNEL_LABELS[value],
  })),
];

const isAuditChannelValue = (value: string): value is AuditChannelValue =>
  value === 'all' || (API_CHANNELS as readonly string[]).includes(value);

/** 时间窗 → ISO 字符串：清空的一侧不返回键，调用方据此不传该参数 */
export const rangeToIso = (
  range: DateRangeValue,
): { from?: string; to?: string } => {
  const result: { from?: string; to?: string } = {};
  if (range.from !== undefined) {
    result.from = dayjs(range.from).startOf('day').toISOString();
  }
  if (range.to !== undefined) {
    result.to = dayjs(range.to).endOf('day').toISOString();
  }
  return result;
};

const describeRange = (range: DateRangeValue): string => {
  if (range.from === undefined) return '全部时间';
  const fromLabel: string = dayjs(range.from).format('YYYY-MM-DD');
  if (range.to === undefined) return `${fromLabel} 起`;
  const toLabel: string = dayjs(range.to).format('YYYY-MM-DD');
  return fromLabel === toLabel ? fromLabel : `${fromLabel} 至 ${toLabel}`;
};

export interface AuditDateRangeFilterProps {
  value: DateRangeValue;
  onChange: (next: DateRangeValue) => void;
  disabled?: boolean;
}

/** 时间窗：Calendar + Popover（range 模式），单日即「该日起」 */
export const AuditDateRangeFilter = ({
  value,
  onChange,
  disabled = false,
}: AuditDateRangeFilterProps) => {
  const [open, setOpen] = useState<boolean>(false);
  const selected: DateRange | undefined =
    value.from === undefined ? undefined : { from: value.from, to: value.to };
  const active: boolean = value.from !== undefined;

  const clear = (): void => {
    onChange({ from: undefined, to: undefined });
  };

  return (
    <div className="flex items-center gap-1">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            disabled={disabled}
            className="min-w-[200px] justify-start font-normal"
            aria-label={`时间窗：${describeRange(value)}`}
          >
            <CalendarDays className="text-muted-foreground" aria-hidden />
            <span className={active ? 'text-foreground' : 'text-muted-foreground'}>
              {describeRange(value)}
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="range"
            selected={selected}
            defaultMonth={value.from}
            numberOfMonths={1}
            autoFocus
            onSelect={(next: DateRange | undefined) => {
              onChange({ from: next?.from, to: next?.to });
            }}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2">
            <span className="text-xs text-muted-foreground">
              按自然日筛选，含起止当天；只点一天表示该日起。
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={clear}
              disabled={!active}
            >
              清除
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {active ? (
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          aria-label="清除时间窗"
          onClick={clear}
        >
          <X aria-hidden />
        </Button>
      ) : null}
    </div>
  );
};

export interface AuditChannelFilterProps {
  value: AuditChannelValue;
  onChange: (next: AuditChannelValue) => void;
  disabled?: boolean;
}

/** 通道：全部 / OpenAPI / MCP / 控制台 / 其他（由 source 前缀派生） */
export const AuditChannelFilter = ({
  value,
  onChange,
  disabled = false,
}: AuditChannelFilterProps) => (
  <Select
    value={value}
    disabled={disabled}
    onValueChange={(next: string) => {
      if (isAuditChannelValue(next)) onChange(next);
    }}
  >
    <SelectTrigger size="sm" className="min-w-[140px]" aria-label="按通道筛选">
      <SelectValue placeholder="全部通道" />
    </SelectTrigger>
    <SelectContent>
      {AUDIT_CHANNEL_OPTIONS.map((option: AuditChannelOption) => (
        <SelectItem key={option.value} value={option.value}>
          {option.label}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);
