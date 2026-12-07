import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactElement, ReactNode } from 'react';
import { tr } from '../lib/i18n';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

const BTN: Record<BtnVariant, string> = {
  primary: 'bg-accent text-white shadow-[0_4px_14px_-4px_color-mix(in_srgb,var(--c-accent)_55%,transparent)] hover:brightness-105 hover:shadow-[0_6px_18px_-4px_color-mix(in_srgb,var(--c-accent)_60%,transparent)] disabled:opacity-45 disabled:shadow-none',
  secondary: 'bg-chip text-fg hover:bg-track/70 disabled:opacity-45',
  ghost: 'bg-transparent text-fg hover:bg-hover disabled:opacity-45',
  danger: 'bg-transparent text-bad hover:bg-bad-bg disabled:opacity-45',
};

export function Button({
  variant = 'secondary', className, children, size = 'md', ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md' | 'lg' }): ReactElement {
  const sz = size === 'sm' ? 'h-8 px-3 text-[13px]' : size === 'lg' ? 'h-11 px-5' : 'h-9 px-4';
  return (
    <button
      type="button"
      className={cx(
        'press inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold cursor-pointer disabled:cursor-not-allowed',
        sz, BTN[variant], className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function IconButton({
  label, className, children, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }): ReactElement {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx('press inline-flex h-8 w-8 items-center justify-center rounded-xl text-muted hover:bg-chip hover:text-fg cursor-pointer', className)}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }): ReactElement {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx('relative h-6 w-[42px] shrink-0 rounded-full transition-colors duration-300 cursor-pointer', checked ? 'bg-accent' : 'bg-track')}
    >
      <span
        className="absolute top-[3px] h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,.18)] transition-[left] duration-300 ease-[cubic-bezier(.34,1.4,.64,1)]"
        style={{ left: checked ? 21 : 3 }}
      />
    </button>
  );
}

export function TextInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>): ReactElement {
  return (
    <input
      className={cx('h-10 rounded-xl border-0 bg-input px-3.5 text-fg placeholder:text-muted/70 outline-none', className)}
      {...rest}
    />
  );
}

export function Spinner({ size = 16 }: { size?: number }): ReactElement {
  return (
    <span
      role="status"
      aria-label={tr('Завантаження')}
      className="inline-block animate-spin rounded-full border-2 border-current border-t-transparent opacity-70"
      style={{ width: size, height: size }}
    />
  );
}

export function Segmented<T extends string>({
  value, options, onChange,
}: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }): ReactElement {
  return (
    <div role="radiogroup" className="inline-flex rounded-xl bg-chip p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'rounded-lg font-semibold cursor-pointer h-8 px-3 text-[13px]',
            value === o.value ? 'bg-card text-fg shadow' : 'text-muted hover:text-fg',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SectionLabel({ children }: { children: ReactNode }): ReactElement {
  return <div className="mb-2 text-[12px] font-medium text-muted">{children}</div>;
}
