// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../entrypoints/graph/App';
import { ellipsis, graphSvg, wrapText } from '../entrypoints/graph/png';
import { layoutGraph } from '../lib/issueGraph';
import type { Issue } from '../types/redmine';
import { CONFIGURED, freezeNow, renderWithToast, withServer } from './dom';
import { myIssue, tasksServer } from './fakeTasks';

/** 10 px на символ. */
const m = (t: string): number => t.length * 10;

describe('текст у картинці', () => {
  it('обрізає з «…» і переносить за словами', () => {
    expect(ellipsis('коротко', 70, m)).toBe('коротко');
    expect(ellipsis('задовгий текст', 60, m)).toBe('задов…');
    expect(ellipsis('ого', 5, m)).toBe('…');
    expect(wrapText('один два три', 80, 2, m)).toEqual(['один два', 'три']);
    expect(wrapText('один два три чотири', 80, 2, m)).toEqual(['один два', 'три чот…']);
    expect(wrapText('наддовгеслово і ще', 80, 2, m)).toEqual(['наддовг…', 'і ще']);
    expect(wrapText('один', 80, 2, m)).toEqual(['один']);
    expect(wrapText('один два три', 80, 1, m)).toEqual(['один дв…']);
  });
});

const rel = { id: 1, issue_id: 3, issue_to_id: 2, relation_type: 'blocks' };
const make = (): Issue[] => [
  { ...myIssue(1, 'Епік', 3), tracker: { id: 3, name: 'Epic' }, assigned_to: { id: 7, name: 'V' } },
  { ...myIssue(2, 'Назва <b> & "лапки"', 3), parent: { id: 1 }, relations: [rel] },
  { ...myIssue(3, 'Закрита', 6), relations: [rel], assigned_to: { id: 7, name: 'V' } },
];

describe('graphSvg', () => {
  it('валідний SVG: кольори теми, екрановані назви, прогрес, стрілка, закрита', () => {
    const layout = layoutGraph(make());
    const { svg, w, h } = graphSvg({ layout, own: new Set([2]), closed: new Set([6]), progress: { 1: { closed: 1, total: 4 } } }, (n) => `c${n}`, m);
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    const texts = [...doc.querySelectorAll('text')].map((t) => t.textContent);
    expect(texts).toContain('Назва <b> & "лапки"');
    expect(texts).toContain('закрито 1 з 4');
    expect(texts).toContain('PortX · 3');
    expect(svg).not.toContain('var(');
    expect(doc.querySelectorAll('[marker-end]')).toHaveLength(1);
    expect(doc.querySelectorAll('[text-decoration="line-through"]')).toHaveLength(1);
    expect([w, h]).toEqual([layout.w + 48, layout.h + 48]);
  });
});

describe('експорт із графа', () => {
  let image: 'ok' | 'error';
  let blob: Blob | null;
  const drawn: number[][] = [];
  const write = vi.fn(async (items: { data: Record<string, Promise<Blob>> }[]) => { await items[0]?.data['image/png']; });
  beforeEach(() => {
    image = 'ok';
    blob = new Blob(['png'], { type: 'image/png' });
    drawn.length = 0;
    write.mockClear();
    vi.stubGlobal('Image', class {
      onload = (): void => undefined;
      onerror = (): void => undefined;
      set src(_: string) { queueMicrotask(() => (image === 'ok' ? this.onload() : this.onerror())); }
    });
    vi.stubGlobal('ClipboardItem', class { constructor(readonly data: Record<string, Promise<Blob>>) {} });
    HTMLCanvasElement.prototype.getContext = (() => ({
      font: '', measureText: (t: string) => ({ width: m(t) }), drawImage: (_: unknown, ...a: number[]) => drawn.push(a),
    })) as never;
    HTMLCanvasElement.prototype.toBlob = (cb) => cb(blob);
  });
  const open = async (issues = make()) => {
    freezeNow(new Date(2026, 11, 24, 11, 0));
    await withServer(CONFIGURED, tasksServer({ issues }).routes);
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', { value: { write }, configurable: true });
    renderWithToast(<App />);
    await screen.findByRole('button', { name: 'Скопіювати PNG' });
    return user;
  };

  it('у буфер — весь граф удвічі більшим', async () => {
    const user = await open();
    await user.click(screen.getByRole('button', { name: 'Скопіювати PNG' }));
    expect(await screen.findByText('Картинку скопійовано — встав у чат')).toBeTruthy();
    const { w, h } = layoutGraph(make());
    expect(drawn).toEqual([[0, 0, (w + 48) * 2, (h + 48) * 2]]);
  });

  it('файлом — з датою в назві; величезний граф вміщується в межі браузера', async () => {
    const links: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) { links.push(this.download); });
    const user = await open([1, 2].flatMap((p) => Array.from({ length: 200 }, (_, i) => myIssue(p * 1000 + i, `T${i}`, 3, [p, `P${p}`]))));
    await user.click(screen.getByRole('button', { name: 'Завантажити PNG' }));
    await waitFor(() => expect(links).toEqual(['redmine-graph-2026-12-24.png']));
    expect(Math.max(...(drawn[0] as number[]))).toBe(8192);
  });

  it.each([['картинка не намалювалась', 'error', true], ['браузер не віддав PNG', 'ok', false]] as const)('%s — тост', async (_, img, hasBlob) => {
    image = img;
    if (!hasBlob) blob = null;
    const user = await open();
    await user.click(screen.getByRole('button', { name: 'Завантажити PNG' }));
    expect(await screen.findByText('Не вдалося зробити PNG')).toBeTruthy();
  });
});
