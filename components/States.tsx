import type { ReactElement, ReactNode } from 'react';
import { browser } from 'wxt/browser';
import { RedmineError, errorMessage } from '../lib/redmine';
import { Button } from './ui';
import { Alert, Clock } from './icons';
import { tr } from '../lib/i18n';

/** Іконка порожнього/центрального стану в кружечку */
function StateIcon({ className, children }: { className: string; children: ReactNode }): ReactElement {
  return <span className={`anim-pop flex h-12 w-12 items-center justify-center rounded-full ${className}`} aria-hidden="true">{children}</span>;
}

export function openOptions(hash = ''): void {
  if (hash) void browser.tabs.create({ url: browser.runtime.getURL(`/options.html#${hash}`) });
  else void browser.runtime.openOptionsPage();
}

export function NotConfigured(): ReactElement {
  return (
    <CenterState
      icon={<StateIcon className="bg-accent-bg text-accent"><Clock size={22} /></StateIcon>}
      title={tr('Підключи Redmine')}
      text={tr('Вкажи адресу Redmine і свій API-ключ — і тут з’явиться статистика.')}
      action={<Button variant="primary" onClick={() => openOptions()}>{tr('Налаштувати')}</Button>}
    />
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }): ReactElement {
  const kind = error instanceof RedmineError ? error.kind : 'http';
  const hint =
    kind === 'auth' ? tr('Перевір API-ключ у налаштуваннях: Redmine → Мій обліковий запис → Ключ доступу до API.')
      : kind === 'forbidden' ? tr('Адміністратор має увімкнути REST API: Адміністрування → Налаштування → API.')
        : kind === 'network' ? tr('Перевір адресу Redmine та інтернет або VPN.')
          : kind === 'notConfigured' ? tr('Відкрий налаштування і вкажи адресу та ключ.')
            : tr('Спробуй ще раз трохи згодом.');
  const settingsFirst = kind === 'auth' || kind === 'notConfigured';
  return (
    <CenterState
      icon={<StateIcon className="bg-bad-bg text-bad"><Alert size={22} /></StateIcon>}
      title={errorMessage(error)}
      text={hint}
      action={
        <div className="flex gap-2">
          {onRetry && !settingsFirst && <Button variant="primary" onClick={onRetry}>{tr('Повторити')}</Button>}
          <Button variant={settingsFirst ? 'primary' : 'secondary'} onClick={() => openOptions()}>{tr('Налаштування')}</Button>
        </div>
      }
    />
  );
}

export function CenterState({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }): ReactElement {
  return (
    <div className="flex grow flex-col items-center justify-center gap-3 px-8 py-10 text-center">
      {icon}
      <div className="text-[16px] font-semibold">{title}</div>
      {text && <div className="text-[13px] leading-relaxed text-muted">{text}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function SkeletonRows({ rows = 4 }: { rows?: number }): ReactElement {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="skeleton h-4 w-14" />
          <div className="skeleton h-4 w-8" />
          <div className="skeleton h-3 grow" />
        </div>
      ))}
    </div>
  );
}

const EMPTY_TONE = {
  muted: 'bg-chip text-muted',
  good: 'bg-good-bg text-good',
  accent: 'bg-accent-bg text-accent',
} as const;

/** Порожній стан у стилі панелі сповіщень: іконка в кружечку, заголовок, підказка, дія. */
export function EmptyState({ icon, title, text, action, tone = 'muted', className }: {
  icon: ReactNode; title: string; text?: ReactNode; action?: ReactNode; tone?: keyof typeof EMPTY_TONE; className?: string;
}): ReactElement {
  return (
    <div className={`flex flex-col items-center gap-2 px-4 py-6 text-center ${className ?? ''}`}>
      <span className={`anim-pop flex h-10 w-10 items-center justify-center rounded-full ${EMPTY_TONE[tone]}`} aria-hidden="true">{icon}</span>
      <div className="text-[14px] font-semibold">{title}</div>
      {text && <div className="max-w-[300px] text-[12px] leading-relaxed text-muted">{text}</div>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
