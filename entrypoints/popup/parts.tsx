import type { ReactElement, ReactNode } from 'react';
import { ChevronLeft } from '../../components/icons';
import { IconButton } from '../../components/ui';

export function ScreenHeader({ title, sub, onBack, right }: { title: string; sub?: ReactNode; onBack: () => void; right?: ReactNode }): ReactElement {
  return (
    <div className="flex shrink-0 items-center gap-1.5 px-3 pt-3 pb-2">
      <IconButton label="Назад" onClick={onBack}><ChevronLeft size={18} /></IconButton>
      <div className="min-w-0 grow">
        <div className="truncate text-[16px] font-semibold">{title}</div>
        {sub && <div className="truncate text-[12px] text-muted">{sub}</div>}
      </div>
      {right}
    </div>
  );
}

export function Footer({ children }: { children: ReactNode }): ReactElement {
  return <div className="flex shrink-0 items-center gap-2 border-t border-line/70 bg-bg px-4 py-3">{children}</div>;
}
