import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { parseTime, weekdayLabels } from '../../lib/dates';
import { formatHours, parseHours } from '../../lib/format';
import { cx } from '../../components/ui';
import { tr, type LangSetting } from '../../lib/i18n';

/** Картка з кількома рядками налаштувань і заголовком над нею. */
export function Group({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }): ReactElement {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <div className="flex min-h-8 flex-wrap items-center gap-2 px-1">
        <h2 className="grow text-[14px] font-semibold text-muted">{title}</h2>
        {action}
      </div>
      <div className="overflow-hidden rounded-2xl bg-card">{children}</div>
    </section>
  );
}

/** Рядок: назва й пояснення ліворуч, поле праворуч. */
export function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }): ReactElement {
  return (
    <div data-setting={label} className="flex flex-wrap items-center gap-x-4.5 gap-y-2.5 border-t border-line px-5 py-3.5 first:border-t-0">
      <div className="min-w-0 flex-[1_1_230px]">
        <div className="font-semibold">{label}</div>
        {hint && <div className="text-[13px] text-muted">{hint}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

/** Наслідок налаштувань людською мовою — щоб не рахувати в голові. */
export function Result({ icon, children }: { icon: ReactNode; children: ReactNode }): ReactElement {
  return (
    <div className="flex items-center gap-2.5 bg-accent-bg px-5 py-3 text-[14px]">
      <span className="shrink-0 text-accent">{icon}</span><span>{children}</span>
    </div>
  );
}

export const inputCls = 'h-[38px] rounded-[11px] border-0 bg-chip px-2.5 text-[15px] font-semibold outline-none';

/** Числове поле, яке приймає `1,5`; застосовує значення при валідному вводі. */
export function NumberField({
  value, onChange, width = 64, min = 0, max, unit, label, integer = false,
}: {
  value: number; onChange: (v: number) => void; width?: number; min?: number; max?: number; unit?: string; label: string; integer?: boolean;
}): ReactElement {
  const [text, setText] = useState(formatHours(value));
  // Синхронізуємо текст лише при зміні значення ззовні (скасування, імпорт),
  // а не на монтуванні й не на власний ввід — інакше губиться набране («1,5» → «1.5», «8»+«6» → «86»)
  const last = useRef(value);
  useEffect(() => {
    if (value === last.current) return;
    last.current = value;
    setText((t) => (parseHours(t) === value ? t : formatHours(value)));
  }, [value]);
  return (
    <span className="inline-flex items-center gap-1.5">
      <input
        aria-label={label}
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const n = parseHours(e.target.value);
          if (n === null) return;
          const v = integer ? Math.round(n) : n;
          if (v < min || (max !== undefined && v > max)) return;
          onChange(v);
        }}
        onBlur={() => setText(formatHours(value))}
        className={cx(inputCls, 'text-center')}
        style={{ width }}
      />
      {unit && <span className="text-[14px] text-muted">{unit}</span>}
    </span>
  );
}

export function TextField({ value, onChange, width = 180, label, placeholder }: {
  value: string; onChange: (v: string) => void; width?: number | string; label: string; placeholder?: string;
}): ReactElement {
  return (
    <input
      aria-label={label}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className={inputCls}
      style={{ width }}
    />
  );
}

/**
 * Поле зі списком через кому. Тримає сирий текст локально, щоб нормалізація
 * (`split` → `filter` → `join`) не з'їдала кому й пробіл під час набору.
 * Зовнішнє значення підтягується, лише якщо воно відрізняється від нормалізованого тексту.
 */
export function ListField({ value, onChange, normalize, width = 160, label }: {
  value: string; onChange: (v: string) => void; normalize: (text: string) => string; width?: number | string; label: string;
}): ReactElement {
  const [text, setText] = useState(value);
  useEffect(() => {
    setText((t) => (normalize(t) === value ? t : value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      aria-label={label}
      value={text}
      onChange={(e) => { setText(e.target.value); onChange(e.target.value); }}
      onBlur={() => setText(value)}
      className={inputCls}
      style={{ width }}
    />
  );
}

/** «9», «930», «9:30» → `HH:MM`; не час — null. */
export function readTime(text: string): string | null {
  const m = /^(\d{1,2})[:.]?(\d{2})?$/.exec(text.trim());
  if (!m) return null;
  const out = `${(m[1] as string /* група обов'язкова */).padStart(2, '0')}:${m[2] ?? '00'}`;
  return Number.isNaN(parseTime(out)) ? null : out;
}

/** Час завжди у 24-годинному форматі: рідне поле браузера показує AM/PM за його мовою. */
export function TimeField({ value, onChange, label, disabled }: { value: string; onChange: (v: string) => void; label: string; disabled?: boolean }): ReactElement {
  const [text, setText] = useState(value);
  useEffect(() => { setText((t) => (readTime(t) === value ? t : value)); }, [value]);
  return (
    <input
      aria-label={label} value={text} disabled={disabled} inputMode="numeric" placeholder="09:00"
      onChange={(e) => {
        setText(e.target.value);
        const t = readTime(e.target.value);
        if (t) onChange(t);
      }}
      onBlur={() => setText(value)}
      className={cx(inputCls, 'w-[74px] text-center disabled:opacity-40')}
    />
  );
}

export function SelectField<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string;
}): ReactElement {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} className={cx(inputCls, 'max-w-full cursor-pointer')}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

/** Вибір мови: назви мов — рідною мовою, «як у браузері» — поточною. */
export function LanguageField({ value, onChange }: { value: LangSetting; onChange: (v: LangSetting) => void }): ReactElement {
  return (
    <SelectField label={tr('Мова')} value={value} onChange={onChange}
      options={[{ value: 'uk', label: 'Українська' }, { value: 'en', label: 'English' }, { value: 'auto', label: tr('Як у браузері') }]} />
  );
}

export function WeekdayPicker({ value, onChange, wide = false }: { value: boolean[]; onChange: (v: boolean[]) => void; wide?: boolean }): ReactElement {
  return (
    <div role="group" aria-label={tr('Робочі дні')} className={cx('flex flex-wrap gap-1.5', wide && 'w-full')}>
      {weekdayLabels().map((l, i) => (
        <button
          key={l} type="button" aria-pressed={value[i] === true}
          onClick={() => onChange(value.map((v, j) => (j === i ? !v : v)))}
          className={cx(
            'press h-[38px] rounded-[11px] text-[14px] font-semibold cursor-pointer', wide ? 'flex-1' : 'w-10',
            value[i] ? 'bg-accent text-on-accent' : 'bg-chip text-muted hover:text-fg',
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
