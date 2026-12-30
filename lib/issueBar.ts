/**
 * Кнопки розширення на сторінці задачі Redmine (content script): екшени тасок і «Залогувати» в окремій рамці
 * зліва від кнопок Redmine. Без React — щоб не тягнути його на кожну сторінку; вигляд — `components/issueBar.css`.
 */
import type { ReactElement } from 'react';
import type { IdName } from '../types/redmine';
import { ACTION_ICON } from '../components/actionIcons';
import type { ActionReply, FormReply, IssueButton } from './issueActions';
import { request, sendMessage } from './messages';
import { issueIdFromPath } from './redminePage';
import type { Settings } from './settings';
import {
  describeValue, fieldLabel, inputDefault, keepsValue, mrAnswerKey, pendingInputs, whoAnswerKey, type ActionIcon,
} from './taskActions';
import { tr } from './i18n';

export const BAR_ID = 'rts-actions';
export const LOG_ID = 'rts-log-time';
export const PANEL_ID = 'rts-panel';
/** Скільки висить повідомлення без форми */
export const MESSAGE_MS = 8000;

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Іконка з `components/icons.tsx` як DOM-вузол: ті самі малюнки, що в popup, без react-dom. */
function iconNode(doc: Document, node: ReactElement): Element {
  const { type, props } = node as ReactElement<Record<string, unknown>>;
  if (typeof type === 'function') return iconNode(doc, (type as (p: unknown) => ReactElement)(props));
  const el = doc.createElementNS(SVG_NS, type);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'children') el.append(...[v as ReactElement | ReactElement[]].flat().map((c) => iconNode(doc, c)));
    else el.setAttribute(k.startsWith('stroke') ? k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`) : k, String(v));
  }
  return el;
}

const noticeKey = (id: number): string => `rts-notice:${id}`;

/** Додає рамку з кнопками в панель дій задачі (`#content > .contextual`); повторно не додає. */
export async function mountIssueBar(doc: Document, pathname: string, theme: Settings['view']['theme'], reload: () => void): Promise<boolean> {
  const id = issueIdFromPath(pathname);
  const native = doc.querySelector('#content > .contextual');
  if (id === null || !native || doc.getElementById(BAR_ID)) return false;

  const bar = doc.createElement('span');
  bar.id = BAR_ID;
  native.prepend(bar);

  let busy = false;
  /** Кнопка, форма якої відкрита */
  let opened: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let panel: HTMLElement | null = null;

  const button = (icon: ActionIcon, title: string, onClick: (a: HTMLElement) => void): HTMLAnchorElement => {
    const a = doc.createElement('a');
    a.href = '#';
    a.title = title;
    a.setAttribute('role', 'button');
    a.setAttribute('aria-label', title);
    a.append(iconNode(doc, ACTION_ICON[icon]({ size: 16 })));
    a.addEventListener('click', (e) => {
      e.preventDefault();
      onClick(a);
    });
    return a;
  };

  const closePanel = (): void => {
    clearTimeout(timer);
    doc.removeEventListener('mousedown', onOutside, true);
    panel?.remove();
    panel = null;
    opened?.removeAttribute('aria-expanded');
    opened = null;
  };

  // mousedown, а не click: виділення тексту, що почалось у полі й закінчилось повз вікно, його не закриває
  const onOutside = (e: Event): void => {
    if (!bar.contains(e.target as Node)) closePanel();
  };

  const openPanel = (content: Node): void => {
    closePanel();
    panel = doc.createElement('div');
    panel.id = PANEL_ID;
    panel.dataset.theme = theme; // кольори — як у popup, а не від теми Redmine
    // Redmine слухає ці події на document: стежить за незбереженими полями й гарячими клавішами — наша форма йому не потрібна
    for (const type of ['submit', 'change', 'keydown']) panel.addEventListener(type, (e) => e.stopPropagation());
    panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePanel(); });
    panel.append(content);
    bar.append(panel);
    doc.addEventListener('mousedown', onOutside, true);
    // На вузькому екрані Redmine ставить кнопки ліворуч — панель, притиснута до правого краю рамки, обрізалась би
    if (panel.getBoundingClientRect().left < (native.parentElement as Element /* #content із селектора */).getBoundingClientRect().left) {
      panel.style.right = 'auto';
      panel.style.left = '0';
    }
  };

  const message = (text: string): void => {
    const p = doc.createElement('p');
    p.setAttribute('role', 'status');
    p.textContent = text;
    p.addEventListener('click', closePanel);
    openPanel(p);
    timer = setTimeout(closePanel, MESSAGE_MS);
  };

  const run = async (a: HTMLElement, actionId: string, answers: Record<string, string> | null, form?: FormReply): Promise<void> => {
    if (busy) return;
    busy = true;
    a.setAttribute('aria-busy', 'true');
    const reply = await request<ActionReply>({ type: 'runIssueAction', issueId: id, actionId, answers });
    busy = false;
    a.removeAttribute('aria-busy');
    if (reply?.kind === 'done' || (reply?.kind === 'error' && reply.changed)) {
      // Сторінка показує старі поля — перечитуємо, а результат покажемо вже на новій
      sessionStorage.setItem(noticeKey(id), reply.text);
      reload();
      return;
    }
    if (reply?.kind === 'form') {
      showForm(a, { ...form, ...reply }, answers ?? {});
      return;
    }
    const text = reply?.text ?? tr('Розширення не відповідає — онови сторінку');
    // Помилка після форми — введене лишається
    if (form) showForm(a, { ...form, text }, answers as Record<string, string> /* форма завжди шле відповіді */);
    else message(text);
  };

  const showForm = (a: HTMLElement, form: FormReply, typed: Record<string, string>): void => {
    openPanel(buildForm(doc, form, typed, closePanel, (answers) => void run(a, form.action.id, answers, form)));
    opened = a;
    a.setAttribute('aria-expanded', 'true');
    doc.querySelector<HTMLElement>(`#${PANEL_ID} :is(input, textarea, select, button[type=submit])`)?.focus();
  };

  const log = button('log', tr('Залогувати час (Time Stats)'), () => {
    closePanel();
    void sendMessage({ type: 'openLog', issueId: id });
  });
  log.id = LOG_ID;
  bar.append(log);

  const notice = sessionStorage.getItem(noticeKey(id));
  if (notice !== null) {
    sessionStorage.removeItem(noticeKey(id));
    message(notice);
  }

  const list = await request<IssueButton[]>({ type: 'issueActions', issueId: id });
  for (const b of list ?? []) {
    const a = button(b.icon, b.blocked ? `${b.name} — ${b.blocked}` : b.name, (self) => {
      if (busy) return;
      if (b.blocked) message(`${b.name}: ${b.blocked}`);
      else if (opened === self) closePanel();
      else void run(self, b.id, null);
    });
    if (b.blocked) a.setAttribute('aria-disabled', 'true');
    log.before(a);
  }
  return true;
}

/** Форма перед запуском — ті самі поля й правила, що у формі екшену в popup. */
function buildForm(
  doc: Document, form: FormReply, typed: Record<string, string>, onCancel: () => void, onApply: (answers: Record<string, string>) => void,
): HTMLFormElement {
  const { action, issue, tpl, mrLinks, mrManual, choose, text } = form;
  const inputs = pendingInputs(action, issue);
  const fields: Record<string, HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement> = {};

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, content: string, parent: Element): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag);
    node.textContent = content;
    parent.append(node);
    return node;
  };
  const field = (tag: 'input' | 'textarea' | 'select', key: string, label: string, options: IdName[] = []): void => {
    const wrap = el('label', '', root);
    el('span', label, wrap);
    const f = el(tag, '', wrap);
    for (const o of options) el('option', o.name, f).value = String(o.id);
    fields[key] = f;
  };

  const root = doc.createElement('form');
  el('strong', action.name, root);
  if (text) el('p', text, root).setAttribute('role', 'alert');

  action.changes.forEach((c, ci) => {
    const name = fieldLabel(c.field);
    const own = inputs.filter((i) => i.change === ci);
    if (choose?.change === ci) field('select', whoAnswerKey(ci), name, choose.users);
    else if (mrManual && c.value.kind === 'mrLinks') field('textarea', mrAnswerKey(ci), tr('{0} — MR не знайдено, встав посилання (кожне з нового рядка)', name));
    else if (own.length === 0) {
      const row = el('div', `${name} → `, root);
      row.className = 'rts-change';
      el('b', keepsValue(c, issue) ? tr('вже заповнено — не чіпаю') : describeValue(c.value), row);
    }
    for (const i of own) {
      // Текст довкола плейсхолдера (напр. «Зібрано в ‹версія›») — біля назви поля
      const around = own.length === 1 && c.value.kind === 'value' && c.value.value.trim().length !== i.token.end - i.token.start;
      field(i.token.type === 'mr' ? 'textarea' : 'input', i.key, around ? `${i.label} · ${describeValue(c.value)}` : i.label);
      (fields[i.key] as HTMLInputElement).value = inputDefault(i.token, { tpl, mrLinks });
    }
  });
  for (const [k, f] of Object.entries(fields)) if (typed[k] !== undefined) f.value = typed[k];

  const buttons = el('div', '', root);
  buttons.className = 'rts-buttons';
  const cancel = el('button', tr('Скасувати'), buttons);
  cancel.type = 'button';
  cancel.addEventListener('click', onCancel);
  el('button', tr('Застосувати'), buttons).type = 'submit';
  root.addEventListener('submit', (e) => {
    e.preventDefault();
    onApply({ ...typed, ...Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.value])) });
  });
  return root;
}
