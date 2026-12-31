import { useMemo } from 'react';
import { useToast } from '../../components/Toast';
import { computeAlerts, type Alert } from '../../lib/alerts';
import { formatDM } from '../../lib/dates';
import { tr } from '../../lib/i18n';
import { sendMessage } from '../../lib/messages';
import { statsConfig } from '../../lib/notifications';
import { hoursByDay } from '../../lib/stats';
import { setOkMark } from '../../lib/storage';
import type { PopupCtx } from './types';

/** Алерти для дзвіночка й банера «Сьогодні» і позначка «Це норм» на всі дні алерту. */
export function useAlerts(ctx: PopupCtx): { alerts: Alert[]; markOk: (a: Alert, reason: string) => Promise<void> } {
  const { settings: s, okMarks, absences, recent } = ctx;
  const toast = useToast();
  const alerts = useMemo(
    () => (recent ? computeAlerts(new Date(), hoursByDay(recent), statsConfig(s, absences), okMarks, s.alerts) : []),
    [recent, okMarks, absences, s],
  );
  const markOk = async (a: Alert, reason: string): Promise<void> => {
    // Дні з «Це норм» в алерти не потрапляють (lib/alerts.ts gapFor) — скасування просто знімає позначки
    for (const d of a.days) await setOkMark(d.date, reason);
    await sendMessage({ type: 'refreshBadge' });
    toast({
      text: tr('Позначено «{0}» · {1}', reason, a.days.map((d) => formatDM(d.date)).join(', ')),
      undo: async () => {
        for (const d of a.days) await setOkMark(d.date, null);
        await sendMessage({ type: 'refreshBadge' });
      },
      duration: s.form.undoSeconds * 1000,
    });
  };
  return { alerts, markOk };
}
