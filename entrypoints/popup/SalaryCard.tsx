import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Eye, EyeOff, Money } from '../../components/icons';
import { IconButton, cx } from '../../components/ui';
import { getPayHistory, getUsdRate } from '../../lib/data';
import { formatDM, monthEnd, todayISO, type MonthKey } from '../../lib/dates';
import { formatHours } from '../../lib/format';
import { tr } from '../../lib/i18n';
import { statsConfig } from '../../lib/notifications';
import { averageDaily, averageMonths, estimateSalary, formatMoney, salaryRateDate } from '../../lib/salary';
import type { TimeEntry } from '../../types/redmine';
import type { PopupCtx } from './types';

/** Приблизна зарплата за обраний місяць. Суми сховані, доки не натиснуто «око»; до того й курс не запитується. */
export function SalaryCard({ ctx, month, entries }: { ctx: PopupCtx; month: MonthKey; entries: TimeEntry[] }): ReactElement {
  const { settings: s, okMarks, absences, salaryShown: shown } = ctx;
  const today = todayISO();
  const rateDate = salaryRateDate(month, today);
  const [usd, setUsd] = useState<{ date: string; rate: number | null } | null>(null);

  useEffect(() => {
    if (!shown) return;
    let alive = true;
    getUsdRate(rateDate)
      .catch(() => null)
      .then((rate) => { if (alive) setUsd({ date: rateDate, rate }); });
    return () => { alive = false; };
  }, [shown, rateDate]);

  // Курс від іншого місяця не показуємо, поки вантажиться свій
  const loaded = usd?.date === rateDate ? usd : null;
  const rate = loaded?.rate ?? null;
  const est = useMemo(
    () => (rate === null ? null : estimateSalary(entries, month, today, statsConfig(s, absences), okMarks, s.salary, rate)),
    [entries, month, today, s, absences, okMarks, rate],
  );
  const money = (n: number): string => (est?.over ? formatMoney(n, true) : `≈ ${formatMoney(n)}`);

  return (
    <div className="shrink-0 rounded-2xl bg-card py-1.5 pr-2 pl-3.5 text-[13px]">
      <div className="flex items-center gap-2">
        <Money size={17} className="text-muted" />
        <span className="grow font-semibold">{tr('Зарплата')}</span>
        {!shown && <span className="text-muted" aria-hidden="true">••••••</span>}
        <IconButton label={shown ? tr('Сховати суми') : tr('Показати суми')} onClick={() => ctx.setSalaryShown(!shown)}>
          {shown ? <EyeOff size={16} /> : <Eye size={16} />}
        </IconButton>
      </div>
      {shown && !loaded && <div className="pb-1 text-muted">{tr('Завантажую курс НБУ…')}</div>}
      {shown && loaded && rate === null && (
        <div className="pb-1 text-bad">{tr('Не вдалося отримати курс НБУ. Спробуй пізніше.')}</div>
      )}
      {shown && est && rate !== null && (
        <div className="flex flex-col gap-1 pr-2 pb-2">
          {!est.over && <Line label={tr('Зароблено зараз · {0} год', formatHours(est.hours))} value={money(est.earned)} />}
          <Line strong label={est.over ? tr('На руки за місяць · {0} год', formatHours(est.hours)) : tr('Прогноз на кінець місяця · {0} год', formatHours(est.forecastHours))} value={money(est.forecast)} />
          {s.salary.base > 0 && (
            <>
              {/* Аванс рахує бухгалтерія за своїм табелем — завжди приблизно */}
              <Line label={tr('Аванс')} value={`≈ ${formatMoney(est.advance)}`} />
              <Line label={tr('Друга виплата')} value={`≈ ${formatMoney(est.rest)}`} />
            </>
          )}
          {est.vacationDays > 0 && <Vacation key={month} ctx={ctx} month={month} today={today} days={est.vacationDays} />}
          <div className="mt-0.5 text-[12px] text-muted">
            {monthEnd(month) <= today
              ? tr('Курс НБУ на {0}: {1}', formatDM(rateDate), rate)
              : tr('Курс НБУ на {0}: {1}, до кінця місяця зміниться', formatDM(rateDate), rate)}
          </div>
        </div>
      )}
    </div>
  );
}

/** Відпускні: середньоденна за 12 місяців × календарні дні. Історія тягнеться лише тут — коли відпустка є і суми відкрито. */
function Vacation({ ctx, month, today, days }: { ctx: PopupCtx; month: MonthKey; today: string; days: number }): ReactElement {
  const { settings: s, absences } = ctx;
  /** undefined — вантажиться, null — порахувати немає з чого */
  const [daily, setDaily] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    getPayHistory(s, averageMonths(month, today))
      .then((h) => averageDaily(h, absences, s.salary.rate))
      .catch(() => null)
      .then((v) => { if (alive) setDaily(v); });
    return () => { alive = false; };
  }, [s, absences, month, today]);
  return (
    <div className="mt-1 border-t border-line pt-1.5">
      <Line label={tr('Відпускні · {0} дн.', days)} value={daily === undefined ? '…' : daily === null ? '—' : `≈ ${formatMoney(daily * days)}`} />
      <div className="text-[12px] text-muted">
        {daily === null
          ? tr('Не вдалося порахувати середньоденну за минулі місяці')
          : tr('Окремо від зарплати, приблизно: середньоденна за 12 місяців × календарні дні')}
      </div>
    </div>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }): ReactElement {
  return (
    <div className={cx('flex items-baseline gap-2', strong && 'font-semibold')}>
      <span className={cx('grow', !strong && 'text-muted')}>{label}</span>
      <span className="shrink-0 tabular-nums">{value}</span>
    </div>
  );
}
