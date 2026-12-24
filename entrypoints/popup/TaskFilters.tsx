import type { ReactElement } from 'react';
import { Button, cx } from '../../components/ui';
import { filterOptions, filterSize, NO_FILTER, NO_VERSION, type TaskFilter } from '../../lib/taskActions';
import type { Issue } from '../../types/redmine';
import { tr } from '../../lib/i18n';

/** Рядок фільтрів вкладки «Таски»: варіанти — лише ті, що є в завантажених задачах. */
export function TaskFilters({ issues, value, onChange }: { issues: Issue[]; value: TaskFilter; onChange: (f: TaskFilter) => void }): ReactElement {
  const select = (key: keyof TaskFilter, label: string): ReactElement => (
    <select
      aria-label={label} value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })}
      className={cx('h-8 min-w-0 flex-1 rounded-lg border-0 px-2 text-[12px] cursor-pointer', value[key] ? 'bg-accent-bg text-accent' : 'bg-input text-fg')}
    >
      <option value="">{label}</option>
      {filterOptions(issues, key, value[key]).map((v) => <option key={v} value={v}>{v === NO_VERSION ? tr('(без версії)') : v}</option>)}
    </select>
  );
  return (
    <div className="anim-expand flex shrink-0 items-center gap-1.5 px-4 pb-2">
      {select('tracker', tr('Трекер'))}
      {select('status', tr('Статус'))}
      {select('version', tr('Версія'))}
      {filterSize(value) > 0 && <Button size="sm" variant="ghost" onClick={() => onChange(NO_FILTER)}>{tr('Скинути')}</Button>}
    </div>
  );
}
