import { tr } from '../../lib/i18n';

export type SectionId = 'workday' | 'alerts' | 'meetings' | 'tasks' | 'connection' | 'salary' | 'view' | 'data';

export interface Found { section: SectionId; label: string }

/**
 * Рядки, які можна знайти пошуком. Підпис — той самий, що в `Row`: за ним прокручуємо до рядка
 * (що кожен справді є у своєму розділі, перевіряє тест).
 */
export function searchIndex(): Found[] {
  const rows: Record<SectionId, string[]> = {
    workday: [
      tr('Скільки годин на день'), tr('Робочі дні'), tr('Обід'), tr('Днів назад'), tr('Місяць закривається'), tr('Найбільше за один запис'),
      tr('Вранці, якщо вчора не добрав'), tr('Увечері, якщо сьогодні менше норми'),
      tr('Крок − / +'), tr('Швидкі значення'), tr('Нещодавні задачі за'), tr('Час на «Скасувати»'), tr('Пам\'ятати останню активність'),
    ],
    alerts: [
      tr('Скоро закриється місяць'), tr('Останній день для дня з нестачею'), tr('Вчора менше норми'), tr('Досягнення і стрік'),
      tr('Нова таска на мені'), tr('Статус моєї таски змінив хтось інший'), tr('Новий коментар у моїй тасці'), tr('Таску розблоковано'), tr('У які години'),
      tr('Причини для «Це норм»'),
    ],
    meetings: [tr('Спринт'), tr('Джерело версій'), tr('Версії'), tr('Шаблони')],
    tasks: [tr('Кнопки')],
    connection: [tr('Адреса й ключ Redmine'), tr('Адреса GitLab'), tr('Токен GitLab'), tr('Чиї MR шукати'), tr('Початкове налаштування')],
    salary: [tr('Ставка на руки за годину'), tr('Оклад до податків'), tr('Податки з окладу')],
    view: [tr('Тема'), tr('Мова'), tr('Бейдж на іконці'), tr('Оновлювати кожні')],
    data: [tr('Експорт налаштувань у JSON'), tr('Імпорт налаштувань з JSON'), tr('Кеш записів'), tr('Очистити кеш'), tr('Дані з Redmine')],
  };
  return (Object.keys(rows) as SectionId[]).flatMap((section) => rows[section].map((label) => ({ section, label })));
}

export function findSettings(query: string): Found[] {
  const q = query.trim().toLowerCase();
  return q ? searchIndex().filter((f) => f.label.toLowerCase().includes(q)) : [];
}
