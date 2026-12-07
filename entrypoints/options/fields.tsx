import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { weekdayLabels } from '../../lib/dates';
import { formatHours, parseHours } from '../../lib/format';
import { cx } from '../../components/ui';
import { tr, type LangSetting } from '../../lib/i18n';

export function Row({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }): ReactElement {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-bg/60 px-3 py-2">
      <div className="min-w-0 grow">
        <div className="text-[13px]">{label}</div>
        {hint && <div className="text-[12px] text-muted">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

const inputCls = 'h-[30px] rounded-lg border-0 bg-input px-2 text-[13px] outline-none';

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
    <span className="flex items-center gap-1.5">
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
        className={cx(inputCls, 'text-right')}
        style={{ width }}
      />
      {unit && <span className="w-8 text-[12px] text-muted">{unit}</span>}
    </span>
  );
}

export function TextField({ value, onChange, width = 160, label, placeholder }: {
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

export function TimeField({ value, onChange, label, disabled }: { value: string; onChange: (v: string) => void; label: string; disabled?: boolean }): ReactElement {
  return (
    <input
      type="time" aria-label={label} value={value} disabled={disabled}
      onChange={(e) => e.target.value && onChange(e.target.value)}
      className={cx(inputCls, 'disabled:opacity-40')}
    />
  );
}

export function SelectField<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string;
}): ReactElement {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} className={cx(inputCls, 'cursor-pointer')}>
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

export function WeekdayPicker({ value, onChange, size = 'md' }: { value: boolean[]; onChange: (v: boolean[]) => void; size?: 'md' | 'lg' }): ReactElement {
  return (
    <div role="group" aria-label={tr('Робочі дні')} className={cx('flex gap-1', size === 'lg' && 'w-full gap-1.5')}>
      {weekdayLabels().map((l, i) => (
        <button
          key={l} type="button" aria-pressed={value[i] === true}
          onClick={() => onChange(value.map((v, j) => (j === i ? !v : v)))}
          className={cx(
            'rounded-lg font-semibold cursor-pointer',
            size === 'lg' ? 'h-10 flex-1' : 'h-[34px] w-9 text-[13px]',
            value[i] ? 'bg-accent-bg text-accent' : 'bg-chip text-muted hover:text-fg',
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
