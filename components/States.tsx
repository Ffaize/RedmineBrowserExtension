import type { ReactElement, ReactNode } from 'react';
import { browser } from 'wxt/browser';
import { RedmineError, errorMessage } from '../lib/redmine';
import { Button } from './ui';
import { Alert } from './icons';

export function openOptions(hash = ''): void {
  if (hash) void browser.tabs.create({ url: browser.runtime.getURL(`/options.html#${hash}`) });
  else void browser.runtime.openOptionsPage();
}

export function NotConfigured(): ReactElement {
  return (
    <CenterState
      icon={<span className="text-3xl">⏱️</span>}
      title="Підключи Redmine"
      text="Вкажи адресу Redmine і свій API-ключ — і тут з’явиться статистика."
      action={<Button variant="primary" onClick={() => openOptions()}>Налаштувати</Button>}
    />
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }): ReactElement {
  const kind = error instanceof RedmineError ? error.kind : 'http';
  const hint =
    kind === 'auth' ? 'Перевір API-ключ у налаштуваннях: Redmine → Мій обліковий запис → Ключ доступу до API.'
      : kind === 'forbidden' ? 'Адміністратор має увімкнути REST API: Адміністрування → Налаштування → API.'
        : kind === 'network' ? 'Перевір адресу Redmine та інтернет або VPN.'
          : kind === 'notConfigured' ? 'Відкрий налаштування і вкажи адресу та ключ.'
            : 'Спробуй ще раз трохи згодом.';
  const settingsFirst = kind === 'auth' || kind === 'notConfigured';
  return (
    <CenterState
      icon={<Alert size={28} className="text-bad" />}
      title={errorMessage(error)}
      text={hint}
      action={
        <div className="flex gap-2">
          {onRetry && !settingsFirst && <Button variant="primary" onClick={onRetry}>Повторити</Button>}
          <Button variant={settingsFirst ? 'primary' : 'secondary'} onClick={() => openOptions()}>Налаштування</Button>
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
