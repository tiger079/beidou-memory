import { Link } from 'react-router-dom';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@client/src/components/ui/card';
import { Button } from '@client/src/components/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@client/src/components/ui/form';
import { Input } from '@client/src/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Textarea } from '@client/src/components/ui/textarea';
import {
  AGENT_CHANNEL_OPTIONS,
  AGENT_TYPE_OPTIONS,
  type AgentFormData,
} from './agent-constants';

interface AgentRegisterFormProps {
  form: UseFormReturn<AgentFormData>;
  submitting: boolean;
  onSubmit: (data: AgentFormData) => void;
}

const AgentRegisterForm = ({ form, submitting, onSubmit }: AgentRegisterFormProps) => {
  const { t } = useTranslation('agents');
  return (
    <Card className="rounded-3xl">
      <CardHeader>
        <CardTitle className="text-base font-medium">{t('form.title')}</CardTitle>
        <CardDescription>{t('form.subtitle')}</CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit((data) => onSubmit(data))}
            className="flex flex-col gap-6"
          >
            <div className="flex flex-wrap gap-4">
              <FormField
                control={form.control}
                name="agentName"
                render={({ field }) => (
                  <FormItem className="min-w-60 flex-1">
                    <FormLabel>
                      {t('form.nameLabel')}{' '}
                      <span aria-hidden="true" className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input placeholder={t('form.namePlaceholder')} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="agentType"
                render={({ field }) => (
                  <FormItem className="w-56">
                    <FormLabel>
                      {t('form.typeLabel')}{' '}
                      <span aria-hidden="true" className="text-destructive">*</span>
                    </FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder={t('form.typePlaceholder')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {AGENT_TYPE_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {t(option.labelKey)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="channel"
                render={({ field }) => (
                  <FormItem className="w-56">
                    <FormLabel>
                      {t('form.channelLabel')}{' '}
                      <span aria-hidden="true" className="text-destructive">*</span>
                    </FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder={t('form.channelPlaceholder')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {AGENT_CHANNEL_OPTIONS.map((option) => (
                          <SelectItem
                            key={option.value}
                            value={option.value}
                            disabled={option.disabled}
                          >
                            {t(option.labelKey)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="background"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('form.backgroundLabel')}</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder={t('form.backgroundPlaceholder')}
                      className="min-h-24"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border bg-background/40 px-4 py-3">
              <span className="text-xs text-muted-foreground">{t('form.traitsHint')}</span>
              <Link
                to="/"
                className="font-mono text-xs font-semibold text-primary underline-offset-4 hover:underline"
              >
                {t('form.traitsLink')}
              </Link>
            </div>

            <Button type="submit" disabled={submitting} className="self-start">
              {submitting ? t('form.submitting') : t('form.submit')}
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
};

export default AgentRegisterForm;
