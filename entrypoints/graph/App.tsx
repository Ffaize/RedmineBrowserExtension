import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactElement } from 'react';
import { browser } from 'wxt/browser';
import type { Issue, IssueStatus } from '../../types/redmine';
import { useSettings, useTheme } from '../../components/hooks';
import { Check, Clock, Copy, Download, External, Flag, Graph, Minus, Plus, Refresh, Search } from '../../components/icons';
import { CenterState, ErrorState, NotConfigured, SkeletonRows } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { useToast } from '../../components/Toast';
import { TRACKER_STYLE, TrackerBadge } from '../../components/TrackerBadge';
import { Button, IconButton, Spinner, Switch, cx } from '../../components/ui';
import { clearGraphCache, getBlockerChain, getEpicProgress, getIssueNet, getMe, getMyTasks, getStatuses, takeIssue } from '../../lib/data';
import { layoutGraph, NODE_H, NODE_W, relationLabel, trackerKind, type EpicProgress, type GraphEdge, type GraphNode } from '../../lib/issueGraph';
import { sendMessage } from '../../lib/messages';
import { errorMessage } from '../../lib/redmine';
import { isConfigured, type Settings } from '../../lib/settings';
import { planSummary, splitByAssignee, takeAction } from '../../lib/taskActions';
import { graphPng } from './png';
import { edgeView, fitView, zoomAt, type View } from './view';
import { todayISO } from '../../lib/dates';
import { tr } from '../../lib/i18n';

/** Перший показ — не дрібніше: назви ще можна прочитати. */
const READABLE_ZOOM = 0.55;
const ZOOM_STEP = 1.25;

export default function App(): ReactElement {
  const { settings: s } = useSettings();
  useTheme(s?.view.theme);
  if (!s) return <div className="p-6"><SkeletonRows rows={6} /></div>;
  if (!isConfigured(s)) return <div className="flex min-h-screen"><NotConfigured /></div>;
  return <GraphScreen s={s} />;
}

const byId = (list: Issue[]): Map<number, Issue> => new Map(list.map((i) => [i.id, i]));

function GraphScreen({ s }: { s: Settings }): ReactElement {
  const toast = useToast();
  const [issues, setIssues] = useState<Map<number, Issue> | null>(null);
  const [own, setOwn] = useState<Set<number>>(new Set());
  const [closed, setClosed] = useState<Set<number>>(new Set());
  const [showClosed, setShowClosed] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [blockersOnly, setBlockersOnly] = useState(false);
  /** Ланцюжок блокерів; null — режим вимкнено або ще вантажиться (тоді видно весь граф) */
  const [chain, setChain] = useState<Issue[] | null>(null);
  const [progress, setProgress] = useState<Record<number, EpicProgress>>({});
  const [query, setQuery] = useState('');
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const canvas = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);

  const visible = useCallback(
    (all: Map<number, Issue>): Issue[] => [...all.values()].filter((i) => showClosed || !closed.has(i.status.id)),
    [showClosed, closed],
  );
  const layout = useMemo(() => layoutGraph(chain ?? (issues ? visible(issues) : [])), [chain, issues, visible]);
  const nodes = useMemo(() => new Map(layout.nodes.map((n) => [n.issue.id, n])), [layout]);

  // Нові картки зсувають розкладку: задача, з якою працюємо, лишається на тому ж місці екрана
  const keep = useRef(0);
  const prevNodes = useRef(nodes);
  useLayoutEffect(() => {
    const a = prevNodes.current.get(keep.current);
    const b = nodes.get(keep.current);
    if (a && b) setView((v) => ({ ...v, x: v.x + (a.x - b.x) * v.k, y: v.y + (a.y - b.y) * v.k }));
    keep.current = 0;
    prevNodes.current = nodes;
  }, [nodes]);
  const addAround = (id: number, net: Issue[]): void => {
    keep.current = id;
    setIssues((prev) => new Map([...(prev as Map<number, Issue>), ...byId(net)])); // картка є ⇒ задачі завантажені
  };

  const load = useCallback(async (force: boolean) => {
    setLoading(true);
    try {
      if (force) await clearGraphCache();
      const [list, me, statuses]: [Issue[], { id: number }, IssueStatus[]] = await Promise.all([getMyTasks(s, force), getMe(s), getStatuses(s)]);
      const mine = splitByAssignee(list, me.id).mine.map((i) => i.id);
      const all = byId(await getIssueNet(s, mine, force));
      const el = canvas.current as HTMLDivElement; // полотно є завжди, поки екран відкритий
      setOwn(new Set(mine));
      setClosed(new Set(statuses.filter((x) => x.is_closed).map((x) => x.id)));
      setIssues(all);
      setSelected(null);
      setError(null);
      if (all.size) setView(fitView({ w: el.clientWidth, h: el.clientHeight }, layoutGraph([...all.values()]), READABLE_ZOOM));
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [s]);

  useEffect(() => { void load(false); }, [load]);

  const show = useCallback((list: Issue[]): void => {
    const el = canvas.current as HTMLDivElement;
    if (list.length) setView(fitView({ w: el.clientWidth, h: el.clientHeight }, layoutGraph(list), READABLE_ZOOM));
  }, []);
  useEffect(() => {
    if (!blockersOnly || !issues) return undefined;
    let stale = false;
    getBlockerChain(s, [...own]).then(
      (list) => {
        if (stale) return;
        setChain(list);
        show(list);
      },
      (e: unknown) => {
        if (stale) return;
        setBlockersOnly(false);
        toast({ text: errorMessage(e), tone: 'error', duration: 5000 });
      },
    );
    return () => { stale = true; };
  }, [s, blockersOnly, issues, own, show, toast]);
  const toggleBlockers = (on: boolean): void => {
    setBlockersOnly(on);
    setSelected(null);
    if (!on && chain) {
      setChain(null);
      show(visible(issues as Map<number, Issue>)); // ланцюжок є ⇒ задачі завантажені
    }
  };

  // На графі лише гілки моїх задач, тож нащадків епіка рахуємо окремо; збій — просто без прогресу
  useEffect(() => {
    if (!issues) return undefined;
    let stale = false;
    const epics = [...issues.values()].filter((i) => trackerKind(i.tracker.name) === 'epic').map((i) => i.id);
    getEpicProgress(s, epics).catch(() => ({})).then((p) => { if (!stale) setProgress(p); });
    return () => { stale = true; };
  }, [s, issues]);

  // React вішає wheel пасивно — preventDefault працює лише з власним слухачем
  useEffect(() => {
    const el = canvas.current as HTMLDivElement;
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setView((v) => zoomAt(v, e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const zoom = (factor: number): void => {
    const el = canvas.current as HTMLDivElement;
    setView((v) => zoomAt(v, el.clientWidth / 2, el.clientHeight / 2, factor));
  };
  const fit = (): void => {
    const el = canvas.current as HTMLDivElement;
    setView(fitView({ w: el.clientWidth, h: el.clientHeight }, layout));
  };

  /** Картинка того, що зараз на графі (весь граф, не лише видима частина). */
  const exportPng = async (to: 'clipboard' | 'file'): Promise<void> => {
    try {
      const png = graphPng({ layout, own, closed, progress });
      if (to === 'clipboard') {
        // Проміс, а не готовий blob: інакше браузер уже не вважає це дією користувача
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
        toast({ text: tr('Картинку скопійовано — встав у чат') });
        return;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await png);
      a.download = `redmine-graph-${todayISO()}.png`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      toast({ text: errorMessage(e), tone: 'error', duration: 5000 });
    }
  };

  /** Вибрати задачу і дотягнути її сусідів; сама вона лишається під курсором. */
  const select = async (node: GraphNode): Promise<void> => {
    const { id } = node.issue;
    if (selected === id) {
      setSelected(null);
      return;
    }
    setSelected(id);
    if (chain) return; // у ланцюжку лише підсвічуємо — сусіди тут зайві
    setBusy(id);
    try {
      addAround(id, await getIssueNet(s, [id]));
    } catch (e) {
      toast({ text: errorMessage(e), tone: 'error', duration: 5000 });
    } finally {
      setBusy(null);
    }
  };

  /** Перечитати задачу з оточенням і список моїх — без скидання камери. */
  const refreshAround = async (id: number): Promise<void> => {
    const [list, me, net] = await Promise.all([getMyTasks(s, true), getMe(s), getIssueNet(s, [id], true)]);
    setOwn(new Set(splitByAssignee(list, me.id).mine.map((i) => i.id)));
    addAround(id, net);
  };

  const take = async (id: number): Promise<void> => {
    setBusy(id);
    try {
      const { plan, undo } = await takeIssue(s, id);
      toast({
        text: planSummary(id, takeAction().name, plan), duration: s.form.undoSeconds * 1000,
        undo: async () => { try { await undo(); } finally { await refreshAround(id); } },
      });
      await refreshAround(id);
    } catch (e) {
      toast({ text: errorMessage(e), tone: 'error', duration: 7000 });
    } finally {
      setBusy(null);
    }
  };

  /** Що підсвітити: знайдене пошуком, інакше вибрана задача із сусідами; null — усе однаково. */
  const lit = useMemo((): Set<number> | null => {
    const q = query.trim().replace(/^#/, '').toLowerCase();
    if (q) {
      return new Set(layout.nodes.filter(({ issue: i }) => String(i.id).includes(q) || i.subject.toLowerCase().includes(q)).map((n) => n.issue.id));
    }
    if (selected === null) return null;
    return new Set([selected, ...layout.edges.filter((e) => e.from === selected || e.to === selected).flatMap((e) => [e.from, e.to])]);
  }, [query, selected, layout]);

  const trackers = useMemo(() => {
    const out = new Map<string, number>();
    for (const { issue } of layout.nodes) out.set(issue.tracker.name, (out.get(issue.tracker.name) ?? 0) + 1);
    return [...out].sort((a, b) => b[1] - a[1]);
  }, [layout]);

  const onDown = (e: PointerEvent<HTMLDivElement>): void => {
    if ((e.target as Element).closest('button')) return;
    drag.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    const dy = e.clientY - drag.current.y;
    drag.current = { x: e.clientX, y: e.clientY };
    setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  };
  const onUp = (): void => { drag.current = null; };

  return (
    <div className="flex h-screen flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-card px-5 py-3">
        <h1 className="flex items-center gap-2 text-[16px] font-semibold"><Graph size={18} className="text-accent" />{tr('Граф задач')}</h1>
        <label className="flex h-9 w-64 items-center gap-2 rounded-xl bg-input px-3">
          <Search size={14} className="text-muted" />
          <input aria-label={tr('Пошук на графі')} placeholder={tr('Номер або назва')} value={query} onChange={(e) => setQuery(e.target.value)}
            className="min-w-0 grow border-0 bg-transparent text-[13px] outline-none placeholder:text-muted/70" />
        </label>
        <div className="flex flex-wrap items-center gap-1.5">
          {trackers.map(([name, n]) => (
            <span key={name} className="inline-flex items-center gap-1 text-[12px] text-muted"><TrackerBadge name={name} />{n}</span>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-3 text-[12px] text-muted">
          <Legend />
          <span className="flex items-center gap-2">{tr('Що мене блокує')}<Switch checked={blockersOnly} onChange={toggleBlockers} label={tr('Лише ланцюжок блокерів')} /></span>
          <span className="flex items-center gap-2">{tr('Закриті')}<Switch checked={showClosed} onChange={setShowClosed} label={tr('Показувати закриті')} /></span>
          <IconButton label={tr('Оновити')} disabled={loading} onClick={() => void load(true)}>{loading ? <Spinner /> : <Refresh size={16} />}</IconButton>
        </div>
      </header>

      <div className="relative min-h-0 grow">
        <div
          ref={canvas} data-testid="canvas" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          className="absolute inset-0 cursor-grab touch-none overflow-hidden bg-bg select-none active:cursor-grabbing"
        >
          <div data-testid="world" className="absolute top-0 left-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
            {layout.boxes.map((b) => (
              <section key={b.project.id} aria-label={b.project.name} className="absolute rounded-2xl border border-line bg-card/60" style={{ left: b.x, top: b.y, width: b.w, height: b.h }}>
                <div className="flex items-center gap-2 px-5 pt-3 text-[14px] font-semibold text-muted">
                  <span className="truncate">{b.project.name}</span>
                  <span className="rounded-full bg-chip px-1.5 text-[12px]">{b.count}</span>
                </div>
              </section>
            ))}
            <Edges edges={layout.edges} nodes={nodes} lit={lit} selected={selected} w={layout.w} h={layout.h} />
            {layout.nodes.map((n) => (
              <NodeCard
                key={n.issue.id} node={n} own={own.has(n.issue.id)} closed={closed.has(n.issue.status.id)} busy={busy === n.issue.id}
                progress={progress[n.issue.id]} selected={selected === n.issue.id} dim={lit !== null && !lit.has(n.issue.id)}
                onTake={() => void take(n.issue.id)} onLog={() => void sendMessage({ type: 'openLog', issueId: n.issue.id })}
                onSelect={() => void select(n)} onOpen={() => void browser.tabs.create({ url: `${s.url}/issues/${n.issue.id}` })}
              />
            ))}
          </div>
        </div>

        {!issues && !error && <div className="absolute inset-0 p-6"><SkeletonRows rows={6} /></div>}
        {error !== null && <div className="absolute inset-0 flex bg-bg"><ErrorState error={error} onRetry={() => void load(true)} /></div>}
        {issues?.size === 0 && error === null && (
          <div className="absolute inset-0 flex">
            <CenterState
              icon={<span className="flex h-12 w-12 items-center justify-center rounded-full bg-good-bg text-good"><Check size={22} /></span>}
              title={tr('Відкритих тасок немає')} text={tr('На тобі зараз нічого не висить')} />
          </div>
        )}
        {chain?.length === 0 && error === null && (
          <div className="pointer-events-none absolute inset-0 flex">
            <CenterState
              icon={<span className="flex h-12 w-12 items-center justify-center rounded-full bg-good-bg text-good"><Check size={22} /></span>}
              title={tr('Тебе ніщо не блокує')} text={tr('Відкритих блокерів у твоїх задач немає')} />
          </div>
        )}
        {layout.nodes.length > 0 && (
          <div className="absolute right-4 bottom-4 flex items-center gap-1 rounded-2xl bg-elevated p-1 shadow-lg">
            <IconButton label={tr('Зменшити')} onClick={() => zoom(1 / ZOOM_STEP)}><Minus size={16} /></IconButton>
            <span className="w-11 text-center text-[12px] text-muted">{`${Math.round(view.k * 100)}%`}</span>
            <IconButton label={tr('Збільшити')} onClick={() => zoom(ZOOM_STEP)}><Plus size={16} /></IconButton>
            <Button size="sm" variant="ghost" onClick={fit}>{tr('Усе на екран')}</Button>
            <IconButton label={tr('Скопіювати PNG')} onClick={() => void exportPng('clipboard')}><Copy size={16} /></IconButton>
            <IconButton label={tr('Завантажити PNG')} onClick={() => void exportPng('file')}><Download size={16} /></IconButton>
          </div>
        )}
      </div>
    </div>
  );
}


function Legend(): ReactElement {
  const line = (color: string, dash?: string): ReactElement => (
    <svg aria-hidden="true" width="24" height="6"><path d="M0 3h24" stroke={color} strokeWidth="2" strokeDasharray={dash} /></svg>
  );
  return (
    <>
      <span className="flex items-center gap-1.5">{line('var(--c-muted)')}{tr('дочірня')}</span>
      <span className="flex items-center gap-1.5">{line('var(--c-accent)', '5 4')}{tr('пов’язана')}</span>
      <span className="flex items-center gap-1.5">{line('var(--c-red)', '5 4')}{tr('блокує')}</span>
    </>
  );
}

function Edges({ edges, nodes, lit, selected, w, h }: {
  edges: GraphEdge[]; nodes: Map<number, GraphNode>; lit: Set<number> | null; selected: number | null; w: number; h: number;
}): ReactElement {
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute top-0 left-0 overflow-visible" width={w} height={h}>
      <defs>
        <marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 8 4 0 8z" fill="var(--c-red)" /></marker>
      </defs>
      {edges.map((e) => {
        const v = edgeView(e, nodes);
        const active = selected !== null && (e.from === selected || e.to === selected);
        return (
          <g key={e.key} data-edge={`${v.from}-${v.to}`} data-kind={e.kind} opacity={lit && !(lit.has(e.from) && lit.has(e.to)) ? 0.15 : 0.8}>
            <path d={v.d} fill="none" stroke={v.color} strokeWidth={active ? 2.5 : 1.6} strokeDasharray={v.dash} markerEnd={v.arrow ? 'url(#arrow)' : undefined} />
            {active && e.kind === 'related' && (
              <text x={v.mx} y={v.my - 6} textAnchor="middle" fontSize="12" fontWeight="600" fill={v.color} stroke="var(--c-bg)" strokeWidth="4" paintOrder="stroke">
                {relationLabel(v.arrow ? 'blocks' : e.type)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

const CARD_BTN = 'flex h-6 w-6 items-center justify-center rounded-full bg-accent-bg text-accent cursor-pointer hover:bg-accent hover:text-on-accent disabled:opacity-50';

function NodeCard({ node, own, closed, busy, progress, selected, dim, onSelect, onOpen, onTake, onLog }: {
  node: GraphNode; own: boolean; closed: boolean; busy: boolean; progress?: EpicProgress; selected: boolean; dim: boolean; onSelect: () => void; onOpen: () => void;
  onTake: () => void; onLog: () => void;
}): ReactElement {
  const { issue } = node;
  const kind = trackerKind(issue.tracker.name);
  const { line } = TRACKER_STYLE[kind];
  return (
    <div
      className={cx('group absolute overflow-hidden rounded-xl border transition-opacity', kind === 'epic' ? 'border-2 bg-epic-bg' : 'bg-card', own && 'shadow-lg', selected && 'ring-2 ring-accent')}
      style={{ left: node.x, top: node.y, width: NODE_W, height: NODE_H, borderColor: own || kind === 'epic' ? line : 'var(--c-line)', opacity: dim ? 0.2 : closed ? 0.55 : 1 }}
    >
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1" style={{ background: line }} />
      <button type="button" aria-pressed={selected} title={`${own ? `${tr('На тобі')} · ` : ''}${issue.subject}`} onClick={onSelect} className="block h-full w-full cursor-pointer px-3 py-1.5 text-left">
        <span className="flex items-center gap-1.5 pr-5">
          <TrackerBadge name={issue.tracker.name} className="max-w-[84px]" />
          <span className="font-mono text-[12px] text-muted">{`#${issue.id}`}</span>
          <StatusBadge name={issue.status.name} className="min-w-0 max-w-[84px] shrink!" />
        </span>
        <span className={cx('mt-1 text-[12px] leading-snug', progress ? 'line-clamp-1' : 'line-clamp-2', own && 'font-semibold', closed && 'line-through')}>{issue.subject}</span>
        {progress && (
          <span className="mt-1 flex items-center gap-2 text-[12px] text-muted">
            <span className="h-1.5 grow overflow-hidden rounded-full bg-track">
              <span className="block h-full rounded-full bg-good" style={{ width: `${(progress.closed / progress.total) * 100}%` }} />
            </span>
            {tr('закрито {0} з {1}', progress.closed, progress.total)}
          </span>
        )}
      </button>
      {!closed && (
        <span className="absolute right-1.5 bottom-1.5 flex gap-1 rounded-full bg-card opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          {!own && <button type="button" disabled={busy} aria-label={tr('Взяти на себе #{0}', issue.id)} title={tr('Взяти на себе')} onClick={onTake} className={CARD_BTN}><Flag size={12} /></button>}
          <button type="button" aria-label={tr('Залогувати час у #{0}', issue.id)} title={tr('Залогувати час')} onClick={onLog} className={CARD_BTN}><Clock size={12} /></button>
        </span>
      )}
      <span className="absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center text-muted">
        {busy ? <Spinner size={12} /> : (
          <button type="button" aria-label={tr('Відкрити #{0} в Redmine', issue.id)} title={tr('Відкрити в Redmine')} onClick={onOpen} className="cursor-pointer hover:text-accent"><External size={13} /></button>
        )}
      </span>
    </div>
  );
}
