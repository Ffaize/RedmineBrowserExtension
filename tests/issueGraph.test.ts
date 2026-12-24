import { describe, expect, it, vi } from 'vitest';
import { edgePath, fitView, zoomAt } from '../entrypoints/graph/view';
import { getBlockerChain, getEpicProgress, getIssueNet } from '../lib/data';
import { buildTrees, epicProgress, graphEdges, layoutGraph, NODE_H, NODE_W, relatedOf, relationLabel, trackerKind, type TaskNode } from '../lib/issueGraph';
import type { Issue, IssueRelation } from '../types/redmine';
import { STATUSES, myIssue, tasksServer } from './fakeTasks';
import { fakeFetch } from './fakeRedmine';
import { DEFAULT_SETTINGS } from '../lib/settings';

const S = { ...DEFAULT_SETTINGS, url: 'https://r.test', apiKey: 'K' };
const OTHER = { id: 7, name: 'Vlad Gorshkov' };
const mk = (id: number, extra: Partial<Issue> = {}, status = 3): Issue => ({ ...myIssue(id, `T${id}`, status), ...extra });
const child = (id: number, parent: number, extra: Partial<Issue> = {}): Issue => mk(id, { parent: { id: parent }, ...extra });
const rel = (id: number, from: number, type: string, to: number): IssueRelation => ({ id, issue_id: from, issue_to_id: to, relation_type: type });
const net = (...list: Issue[]): Map<number, Issue> => new Map(list.map((i) => [i.id, i]));
/** Дерево рядком: чужі — у дужках, згорнуті — після «+». */
const show = (n: TaskNode): string => {
  const kids = n.children.map(show).join(' ');
  const extra = n.extra.map(show).join(' ');
  return `${n.own ? n.issue.id : `(${n.issue.id})`}${kids && `[${kids}]`}${extra && `+[${extra}]`}`;
};

describe('трекер', () => {
  it.each([
    ['Epic', 'epic'], ['Епік', 'epic'], ['User Story', 'story'], ['Bug', 'bug'], ['Defect', 'bug'], ['Помилка', 'bug'],
    ['Feature', 'feature'], ['Task', 'task'], ['Завдання', 'task'], ['Meeting', 'other'],
  ])('%s → %s', (name, kind) => expect(trackerKind(name)).toBe(kind));
});

describe('related', () => {
  it('тип читається з боку задачі; блокери зверху; невидима задача — без issue', () => {
    const me = mk(1, { relations: [rel(1, 1, 'relates', 9), rel(2, 2, 'blocks', 1), rel(3, 1, 'blocks', 3), rel(4, 4, 'custom', 1)] });
    expect(relatedOf(me, net(me, mk(2))).map((r) => [r.id, r.type, r.issue?.id])).toEqual([
      [2, 'blocked', 2], [3, 'blocks', undefined], [4, 'custom', undefined], [9, 'relates', undefined],
    ]);
    expect(relatedOf(mk(5), net())).toEqual([]);
  });

  it('підпис типу; невідомий — як є', () => {
    expect(relationLabel('blocked')).toBe('заблокована');
    expect(relationLabel('custom')).toBe('custom');
  });
});

describe('дерево', () => {
  it('мої під чужими батьками; чужі діти — окремо, згорнуті', () => {
    const list = [child(12, 11), child(13, 10)];
    const trees = buildTrees(list, net(mk(10, { assigned_to: OTHER }), child(11, 10, { assigned_to: OTHER }), ...list, child(20, 12, { assigned_to: OTHER })), STATUSES);
    expect(trees.map((g) => [g.project.name, g.count, g.roots.map(show)])).toEqual([['PortX', 2, ['(10)[(11)[12+[(20)]] 13]']]]);
  });

  it('без net — плаский список; невидимий батько не ховає задачу', () => {
    expect(buildTrees([child(1, 99), mk(2)], net(), STATUSES)[0]?.roots.map(show)).toEqual(['1', '2']);
  });

  it('цикл батьків не вішає і не губить задачі', () => {
    const list = [child(1, 2), child(2, 1)];
    expect(buildTrees(list, net(...list), STATUSES).reduce((n, g) => n + g.count, 0)).toBe(2);
  });
});

describe('граф', () => {
  it('лінії лише між наявними, зв’язок з обох боків — один раз', () => {
    const r = rel(7, 1, 'relates', 2);
    const edges = graphEdges([mk(1, { relations: [r, rel(8, 1, 'blocks', 99)] }), child(2, 1, { relations: [r] }), child(3, 98)]);
    expect(edges.map((e) => [e.key, e.from, e.to, e.kind])).toEqual([['r7', 1, 2, 'related'], ['c2', 1, 2, 'child']]);
  });

  it('картки не накладаються і лежать у рамці свого проєкту; діти правіше за батька', () => {
    const P2 = { id: 2, name: 'Dispatch' };
    const issues = [mk(1), child(2, 1), child(3, 1), child(4, 3), mk(5, { relations: [rel(1, 5, 'relates', 2)] }),
      ...[6, 7, 8, 9].map((id) => mk(id)), mk(10, { project: P2 }), child(11, 1, { project: P2 })];
    const { nodes, boxes, w, h } = layoutGraph(issues);
    expect(nodes).toHaveLength(issues.length);
    for (const a of nodes) {
      for (const b of nodes) {
        if (a !== b) expect(Math.abs(a.x - b.x) >= NODE_W || Math.abs(a.y - b.y) >= NODE_H).toBe(true);
      }
      const box = boxes.find((x) => x.project.id === a.issue.project.id)!;
      expect(a.x >= box.x && a.x + NODE_W <= box.x + box.w && a.y >= box.y && a.y + NODE_H <= box.y + box.h).toBe(true);
      expect(box.x + box.w <= w && box.y + box.h <= h).toBe(true);
    }
    const at = (id: number) => nodes.find((n) => n.issue.id === id)!;
    expect(at(2).x).toBeGreaterThan(at(1).x);
    expect(at(1).y).toBe((at(2).y + at(3).y) / 2);
    expect(boxes.map((b) => [b.project.name, b.count])).toEqual([['Dispatch', 2], ['PortX', 9]]);
    expect(layoutGraph([])).toMatchObject({ nodes: [], w: 0, h: 0 });
  });

  it('камера: усе на екран, масштаб тримає точку під курсором і має межі', () => {
    expect(fitView({ w: 1064, h: 564 }, { w: 2000, h: 500 })).toEqual({ k: 0.5, x: 32, y: 157 });
    expect(fitView({ w: 100, h: 100 }, { w: 5000, h: 5000 }, 0.5)).toEqual({ k: 0.5, x: 32, y: 32 });
    expect(zoomAt({ x: 10, y: 20, k: 1 }, 110, 220, 2)).toEqual({ k: 2, x: -90, y: -180 });
    expect(zoomAt({ x: 0, y: 0, k: 1 }, 0, 0, 100).k).toBe(2);
  });

  it('лінія вперед — до лівого краю, назад — дугою праворуч', () => {
    const n = (x: number) => ({ issue: mk(1), x, y: 0 });
    expect(edgePath(n(0), n(400)).d).toBe(`M${NODE_W} 38 C320 38 320 38 400 38`);
    expect(edgePath(n(0), n(0)).d).toBe(`M${NODE_W} 38 C${NODE_W + 48} 38 ${NODE_W + 48} 38 ${NODE_W} 38`);
  });
});

describe('прогрес епіка', () => {
  it('усі рівні; без дітей — немає; епік в епіку й цикл — без подвійного рахунку', () => {
    const list = [child(2, 1), child(3, 2, { status: { id: 6, name: 'Closed' } }), child(5, 3), mk(8)];
    expect(epicProgress([1, 2, 9], list, new Set([6]))).toEqual({ 1: { closed: 1, total: 3 }, 2: { closed: 1, total: 2 } });
    expect(epicProgress([1], [child(2, 1), child(3, 4), child(4, 3)], new Set([6]))).toEqual({ 1: { closed: 0, total: 1 } });
    expect(epicProgress([3], [child(3, 4), child(4, 3)], new Set([6]))[3]?.closed).toBe(0); // не зависає
  });
});

describe('getBlockerChain', () => {
  const run = async (issues: Issue[], mine: number[]): Promise<number[]> => {
    vi.stubGlobal('fetch', fakeFetch(tasksServer({ issues }).routes).fn);
    return (await getBlockerChain(S, mine)).map((i) => i.id).sort((a, b) => a - b);
  };

  it('ланцюжок до кінця, обидва напрямки запису; незаблоковані мої й ті, кого блокую я, — ні', async () => {
    const [a, b, c, own] = [rel(1, 10, 'blocks', 1), rel(2, 10, 'blocked', 11), rel(3, 1, 'blocks', 50), rel(4, 1, 'relates', 51)];
    expect(await run([
      mk(1, { relations: [a, c, own] }), mk(2), mk(10, { relations: [a, b] }), mk(11, { relations: [b] }), mk(50, { relations: [c] }), mk(51),
    ], [2, 1])).toEqual([1, 10, 11]);
  });

  it('закритий блокер обриває ланцюжок; невидимий і цикл не ламають', async () => {
    const [a, b, hidden] = [rel(1, 10, 'blocks', 1), rel(2, 11, 'blocks', 10), rel(3, 99, 'blocks', 1)];
    expect(await run([mk(1, { relations: [a, hidden] }), mk(10, { relations: [a, b] }, 6), mk(11, { relations: [b] })], [1])).toEqual([]);
    const [x, y] = [rel(5, 20, 'blocks', 21), rel(6, 21, 'blocks', 20)];
    expect(await run([mk(20, { relations: [x, y] }), mk(21, { relations: [x, y] })], [20])).toEqual([20, 21]);
    expect(await getBlockerChain(S, [])).toEqual([]);
  });
});

describe('getEpicProgress', () => {
  it('кілька епіків одним спуском, закриті теж; порожньо — без запитів', async () => {
    const f = fakeFetch(tasksServer({ issues: [mk(1), mk(2), child(3, 1), mk(4, { parent: { id: 3 } }, 6), child(5, 2)] }).routes);
    vi.stubGlobal('fetch', f.fn);
    expect(await getEpicProgress(S, [])).toEqual({});
    expect(f.calls).toHaveLength(0);
    expect(await getEpicProgress(S, [2, 1])).toEqual({ 1: { closed: 1, total: 2 }, 2: { closed: 0, total: 1 } });
    expect(f.calls.map((c) => c.url.searchParams.get('parent_id')).filter(Boolean)).toEqual(['1,2', '3,5', '4']);
  });
});

describe('getIssueNet', () => {
  const load = (issues: Issue[], pageLimit?: number) => {
    const f = fakeFetch(tasksServer({ issues, pageLimit }).routes);
    vi.stubGlobal('fetch', f.fn);
    return f;
  };
  const ids = (l: Issue[]): number[] => l.map((i) => i.id).sort((a, b) => a - b);

  it('усі батьки, усі нащадки (і закриті), прямі зв’язки; чужі гілки й зв’язки батька — ні', async () => {
    const f = load([
      mk(1, { relations: [rel(1, 1, 'relates', 90)] }), child(2, 1), child(3, 2, { relations: [rel(2, 3, 'blocks', 80)] }),
      child(4, 3), mk(5, { parent: { id: 4 } }, 6), child(6, 1), mk(80, { relations: [rel(3, 80, 'relates', 81)] }), mk(81), mk(90),
    ]);
    expect(ids(await getIssueNet(S, [3]))).toEqual([1, 2, 3, 4, 5, 80]);
    expect(f.calls.every((c) => c.url.searchParams.get('include') === 'relations')).toBe(true);
    const n = f.calls.length;
    await getIssueNet(S, [3]);
    expect(f.calls).toHaveLength(n); // з кешу
  });

  it('діти знаходяться і в задачі, що є чиїмось батьком; порожній список — без запитів', async () => {
    const f = load([mk(1), child(2, 1), child(3, 1), child(4, 2)]);
    expect(await getIssueNet(S, [])).toEqual([]);
    expect(f.calls).toHaveLength(0);
    expect(ids(await getIssueNet(S, [1, 4]))).toEqual([1, 2, 3, 4]);
  });

  it('понад 100 задач — кількома запитами й сторінками', async () => {
    const many = Array.from({ length: 150 }, (_, i) => mk(i + 1));
    load(many, 40);
    expect(await getIssueNet(S, many.map((i) => i.id))).toHaveLength(150);
  });
});
