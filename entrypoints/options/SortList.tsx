import { useState, type ReactElement, type ReactNode } from 'react';
import { ChevronDown, Grip } from '../../components/icons';
import { Switch, cx } from '../../components/ui';
import { tr } from '../../lib/i18n';

export interface SortRow {
  title: string;
  sub: string;
  icon?: ReactNode;
  tag?: { text: string; good?: boolean };
}

/** Список із ручкою для порядку, вимикачем у рядку й редактором, що розкривається під своїм рядком. */
export function SortList<T extends { id: string; enabled: boolean }>({ items, onChange, open, onOpen, row, children }: {
  items: T[];
  onChange: (items: T[]) => void;
  open: string | null;
  onOpen: (id: string | null) => void;
  row: (item: T) => SortRow;
  /** Редактор відкритого елемента */
  children: (item: T) => ReactNode;
}): ReactElement {
  const [drag, setDrag] = useState<string | null>(null);
  const move = (id: string, to: number): void => {
    const from = items.findIndex((x) => x.id === id);
    if (to < 0 || to >= items.length || to === from) return;
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };
  return (
    <ul>
      {items.map((item, i) => {
        const r = row(item);
        const isOpen = open === item.id;
        return (
          <li
            key={item.id} aria-label={r.title}
            onDragOver={(e) => { if (drag) { e.preventDefault(); move(drag, i); } }}
            onDrop={(e) => e.preventDefault()}
            className={cx('border-t border-line first:border-t-0', isOpen && 'rounded-2xl bg-bg shadow-[inset_0_0_0_2px_var(--c-accent)]', drag === item.id && 'opacity-50')}
          >
            <div className="flex items-center gap-3 py-3 pr-4.5 pl-3">
              {/* span, а не button: Firefox не дає перетягувати кнопки */}
              <span
                role="button" tabIndex={0} draggable aria-label={tr('Порядок «{0}»: стрілки вгору і вниз', r.title)} title={tr('Перетягни, щоб змінити порядок')}
                onDragStart={(e) => { e.dataTransfer.setData('text/plain', item.id); e.dataTransfer.effectAllowed = 'move'; setDrag(item.id); }}
                onDragEnd={() => setDrag(null)}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                  e.preventDefault();
                  move(item.id, i + (e.key === 'ArrowUp' ? -1 : 1));
                }}
                className="shrink-0 cursor-grab rounded-md p-1 text-muted hover:text-fg"
              ><Grip size={18} /></span>
              <button type="button" aria-expanded={isOpen} onClick={() => onOpen(isOpen ? null : item.id)} className="flex min-w-0 grow items-center gap-3 text-left cursor-pointer">
                {r.icon}
                <span className="min-w-0 grow">
                  <span className="block font-semibold">{r.title}</span>
                  <span className="block truncate text-[13px] text-muted">{r.sub}</span>
                </span>
                {r.tag && <span className={cx('shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-semibold', r.tag.good ? 'bg-good-bg text-good' : 'bg-chip text-muted')}>{r.tag.text}</span>}
                <ChevronDown size={16} className={cx('shrink-0 text-muted transition-transform', isOpen && 'rotate-180')} />
              </button>
              <Switch label={tr('Показувати «{0}»', r.title)} checked={item.enabled} onChange={(enabled) => onChange(items.map((x) => (x.id === item.id ? { ...x, enabled } : x)))} />
            </div>
            {isOpen && <div className="anim-expand px-4.5 pb-4.5">{children(item)}</div>}
          </li>
        );
      })}
    </ul>
  );
}

/** Підпис над полем редактора. */
export function Field({ label, className, children }: { label: string; className?: string; children: ReactNode }): ReactElement {
  return <div className={cx('flex min-w-0 flex-col gap-1.5', className)}><span className="text-[13px] text-muted">{label}</span>{children}</div>;
}

/** Поле на світлому тлі редактора. */
export const editorInput = 'h-[38px] w-full min-w-0 rounded-[11px] border-0 bg-card px-3 text-[15px] outline-none disabled:opacity-50';
