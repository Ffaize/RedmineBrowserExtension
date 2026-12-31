/** Зв'язки між задачами: вид трекера, батьки й діти, related і розкладка графа (чисті функції). */
import type { IdName, Issue } from '../types/redmine';
import { groupIssues, normName } from './taskActions';
import { tr } from './i18n';

// ── Трекер ──────────────────────────────────────────────────

export type TrackerKind = 'epic' | 'story' | 'bug' | 'feature' | 'task' | 'other';

/** Вид трекера за назвою — для іконки й кольору (трекери в кожному Redmine свої). */
export function trackerKind(name: string): TrackerKind {
  const n = normName(name);
  if (/epic|епік/.test(n)) return 'epic';
  if (/story|історі/.test(n)) return 'story';
  if (/bug|defect|баг|помилк|дефект/.test(n)) return 'bug';
  if (/feature|improvement|функці|покращ/.test(n)) return 'feature';
  if (/task|задач|завдан/.test(n)) return 'task';
  return 'other';
}

// ── Related ─────────────────────────────────────────────────

/** Той самий зв'язок з боку другої задачі. */
const INVERSE: Record<string, string> = {
  duplicates: 'duplicated', duplicated: 'duplicates', blocks: 'blocked', blocked: 'blocks',
  precedes: 'follows', follows: 'precedes', copied_to: 'copied_from', copied_from: 'copied_to',
};

export function relationLabel(type: string): string {
  const labels: Record<string, string> = {
    relates: tr('пов’язана з'), duplicates: tr('дублює'), duplicated: tr('має дубль'), blocks: tr('блокує'), blocked: tr('заблокована'),
    precedes: tr('передує'), follows: tr('йде після'), copied_to: tr('скопійована в'), copied_from: tr('скопійована з'),
  };
  return labels[type] ?? type;
}

export interface RelatedIssue {
  id: number;
  /** Тип зв'язку з боку «нашої» задачі */
  type: string;
  /** Немає — Redmine не показує цю задачу */
  issue?: Issue;
}

/** Пов'язані задачі: блокери зверху, далі за номером. */
export function relatedOf(issue: Issue, net: Map<number, Issue>): RelatedIssue[] {
  const rank = (t: string): number => (t === 'blocked' ? 0 : t === 'blocks' ? 1 : 2);
  return (issue.relations ?? [])
    .map((r) => {
      const outgoing = r.issue_id === issue.id;
      const id = outgoing ? r.issue_to_id : r.issue_id;
      return { id, type: outgoing ? r.relation_type : INVERSE[r.relation_type] ?? r.relation_type, issue: net.get(id) };
    })
    .sort((a, b) => rank(a.type) - rank(b.type) || a.id - b.id);
}

/** Номери задач, які блокують цю. */
export function blockersOf(issue: Issue): number[] {
  return (issue.relations ?? []).flatMap((r) => {
    if (r.relation_type === 'blocks' && r.issue_to_id === issue.id) return [r.issue_id];
    if (r.relation_type === 'blocked' && r.issue_id === issue.id) return [r.issue_to_id];
    return [];
  });
}

// ── Батьки й діти ───────────────────────────────────────────

/** Батьки задачі від кореня до найближчого — «Епік › Сторі». Невидимий батько обриває ланцюжок. */
export function parentsOf(issue: Issue, net: ReadonlyMap<number, Issue>): Issue[] {
  const out: Issue[] = [];
  const seen = new Set([issue.id]);
  let id = (net.get(issue.id) ?? issue).parent?.id;
  while (id !== undefined && !seen.has(id)) {
    seen.add(id);
    const up = net.get(id);
    if (!up) break;
    out.unshift(up);
    id = up.parent?.id;
  }
  return out;
}

/** Дочірні задачі, яких немає у списку (`listed`), — за номером. */
export function childrenOf(id: number, net: ReadonlyMap<number, Issue>, listed: ReadonlySet<number>): Issue[] {
  return [...net.values()].filter((i) => i.parent?.id === id && !listed.has(i.id)).sort((a, b) => a.id - b.id);
}

// ── Прогрес епіка ───────────────────────────────────────────

export interface EpicProgress { closed: number; total: number }

/** Закриті й усі нащадки кожного епіка; epic без нащадків — пропускаємо. */
export function epicProgress(epicIds: number[], issues: Issue[], closedStatuses: Set<number>): Record<number, EpicProgress> {
  const kids = new Map<number, Issue[]>();
  for (const i of issues) if (i.parent) kids.set(i.parent.id, [...(kids.get(i.parent.id) ?? []), i]);
  const out: Record<number, EpicProgress> = {};
  for (const id of epicIds) {
    const below = new Map<number, Issue>();
    const queue = [id];
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      for (const k of kids.get(next) ?? []) {
        if (below.has(k.id)) continue;
        below.set(k.id, k);
        queue.push(k.id);
      }
    }
    if (below.size) out[id] = { closed: [...below.values()].filter((i) => closedStatuses.has(i.status.id)).length, total: below.size };
  }
  return out;
}

// ── Граф ────────────────────────────────────────────────────

export const NODE_W = 240;
export const NODE_H = 76;
const GAP_X = 56;
const GAP_Y = 14;
const PAD = 20;
const TITLE = 34;
const BOX_GAP = 56;
/** Задачі без зв'язків у своєму проєкті складаються сіткою. */
const GRID_COLS = 3;

export interface GraphNode { issue: Issue; x: number; y: number }
export interface GraphBox { project: IdName; x: number; y: number; w: number; h: number; count: number }
export interface GraphEdge { key: string; from: number; to: number; kind: 'child' | 'related'; type: string }
export interface GraphLayout { nodes: GraphNode[]; boxes: GraphBox[]; edges: GraphEdge[]; w: number; h: number }

/** Лінії між задачами, які є на графі; зв'язок двох задач Redmine віддає двічі — лишаємо один. */
export function graphEdges(issues: Issue[]): GraphEdge[] {
  const ids = new Set(issues.map((i) => i.id));
  const out = new Map<string, GraphEdge>();
  for (const i of issues) {
    if (i.parent && ids.has(i.parent.id)) {
      out.set(`c${i.id}`, { key: `c${i.id}`, from: i.parent.id, to: i.id, kind: 'child', type: 'child' });
    }
    for (const r of i.relations ?? []) {
      if (ids.has(r.issue_id) && ids.has(r.issue_to_id)) {
        out.set(`r${r.id}`, { key: `r${r.id}`, from: r.issue_id, to: r.issue_to_id, kind: 'related', type: r.relation_type });
      }
    }
  }
  return [...out.values()];
}

/** Рамка на проєкт; усередині дерева зліва направо, під ними пов'язані без дерева (стовпчиком), знизу сіткою — без зв'язків. */
export function layoutGraph(issues: Issue[]): GraphLayout {
  const edges = graphEdges(issues);
  const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
  const nodes: GraphNode[] = [];
  const boxes: GraphBox[] = [];
  let top = 0;
  for (const { project, issues: list } of groupIssues(issues, [])) {
    const ids = new Set(list.map((i) => i.id));
    const kids = new Map<number, Issue[]>();
    const tops: Issue[] = [];
    for (const i of [...list].sort((a, b) => a.id - b.id)) {
      if (i.parent && ids.has(i.parent.id)) kids.set(i.parent.id, [...(kids.get(i.parent.id) ?? []), i]);
      else tops.push(i);
    }

    const y0 = top + TITLE + PAD;
    let y = y0;
    let right = 0;
    const put = (issue: Issue, col: number, nodeY: number): void => {
      const x = PAD + col * (NODE_W + GAP_X);
      nodes.push({ issue, x, y: nodeY });
      right = Math.max(right, x + NODE_W);
    };
    /** Повертає y вузла: батько — посередині між першою й останньою дитиною. */
    const place = (issue: Issue, depth: number): number => {
      const ys = (kids.get(issue.id) ?? []).map((k) => place(k, depth + 1));
      let nodeY = y;
      if (ys.length) nodeY = ((ys[0] as number) + (ys[ys.length - 1] as number)) / 2;
      else y += NODE_H + GAP_Y;
      put(issue, depth, nodeY);
      return nodeY;
    };
    for (const t of tops.filter((i) => kids.has(i.id))) place(t, 0);
    // Стовпчиком: у сітці лінія ховалась би за сусідньою карткою
    for (const t of tops.filter((i) => !kids.has(i.id) && linked.has(i.id))) place(t, 0);
    const alone = tops.filter((i) => !linked.has(i.id));
    alone.forEach((i, n) => put(i, n % GRID_COLS, y + Math.floor(n / GRID_COLS) * (NODE_H + GAP_Y)));
    y += Math.ceil(alone.length / GRID_COLS) * (NODE_H + GAP_Y);

    const h = y - GAP_Y + PAD - top;
    boxes.push({ project, x: 0, y: top, w: right + PAD, h, count: list.length });
    top += h + BOX_GAP;
  }
  return { nodes, boxes, edges, w: Math.max(0, ...boxes.map((b) => b.w)), h: Math.max(0, top - BOX_GAP) };
}
