/** Граф картинкою: розкладка → SVG-текст → canvas → PNG. Без бібліотек і без знімка екрана — завжди весь граф. */
import { TRACKER_STYLE } from '../../components/TrackerBadge';
import { NODE_H, NODE_W, trackerKind, type EpicProgress, type GraphLayout, type GraphNode } from '../../lib/issueGraph';
import { edgeView } from './view';
import { tr } from '../../lib/i18n';

const MARGIN = 24;
const FONT = '"Segoe UI", system-ui, sans-serif';
/** Більшу сторону браузер може не намалювати. */
const MAX_SIDE = 8192;

export interface PngData { layout: GraphLayout; own: Set<number>; closed: Set<number>; progress: Record<number, EpicProgress> }
/** Ширина тексту в px. */
export type Measure = (text: string, size: number, bold: boolean) => number;

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Обрізає з «…», щоб влізло в width. */
export function ellipsis(text: string, width: number, m: (t: string) => number): string {
  if (m(text) <= width) return text;
  let cut = text;
  while (cut && m(`${cut}…`) > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** Рядки за словами, не більше max; зайве — «…». */
export function wrapText(text: string, width: number, max: number, m: (t: string) => number): string[] {
  const lines: string[] = [];
  let rest = text.split(/\s+/);
  while (rest.length && lines.length < max - 1) {
    let n = 1;
    while (n < rest.length && m(rest.slice(0, n + 1).join(' ')) <= width) n++;
    lines.push(ellipsis(rest.slice(0, n).join(' '), width, m));
    rest = rest.slice(n);
  }
  if (rest.length) lines.push(ellipsis(rest.join(' '), width, m));
  return lines;
}

/** SVG усього графа. css — значення змінної теми (`--c-card`), бо всередині картинки стилів сторінки немає. */
export function graphSvg({ layout, own, closed, progress }: PngData, css: (name: string) => string, measure: Measure): { svg: string; w: number; h: number } {
  const color = (v: string): string => v.replace(/var\((--[\w-]+)\)/, (_, name: string) => css(name));
  const text = (x: number, y: number, s: string, size: number, fill: string, bold = false, extra = ''): string =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}"${bold ? ' font-weight="600"' : ''}${extra}>${esc(s)}</text>`;
  const w = layout.w + 2 * MARGIN;
  const h = layout.h + 2 * MARGIN;
  const nodes = new Map(layout.nodes.map((n) => [n.issue.id, n]));
  const muted = css('--c-muted');

  const boxes = layout.boxes.map((b) => `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="20" fill="${css('--c-card')}" fill-opacity="0.6" stroke="${css('--c-line')}"/>`
    + text(b.x + 20, b.y + 27, `${b.project.name} · ${b.count}`, 14, muted, true));

  const edges = layout.edges.map((e) => {
    const v = edgeView(e, nodes);
    return `<path d="${v.d}" fill="none" stroke="${color(v.color)}" stroke-width="1.6"${v.dash ? ` stroke-dasharray="${v.dash}"` : ''}${v.arrow ? ' marker-end="url(#a)"' : ''}/>`;
  });

  const card = (n: GraphNode): string => {
    const { issue } = n;
    const isEpic = trackerKind(issue.tracker.name) === 'epic';
    const line = color(TRACKER_STYLE[trackerKind(issue.tracker.name)].line);
    const mine = own.has(issue.id);
    const done = closed.has(issue.status.id);
    const p = progress[issue.id];
    const x = n.x + 12;
    const tracker = ellipsis(issue.tracker.name, 84, (t) => measure(t, 11, true));
    const idX = x + measure(tracker, 11, true) + 8;
    const id = `#${issue.id}`;
    const statusX = idX + measure(id, 11, false) + 8;
    const title = wrapText(issue.subject, NODE_W - 24, p ? 1 : 2, (t) => measure(t, 12, mine));
    const label = p && tr('закрито {0} з {1}', p.closed, p.total);
    const bar = p && label ? NODE_W - 32 - measure(label, 11, false) : 0;
    return `<g${done ? ' opacity="0.55"' : ''}>`
      + `<rect x="${n.x}" y="${n.y}" width="${NODE_W}" height="${NODE_H}" rx="12" fill="${css(isEpic ? '--c-violet-bg' : '--c-card')}" stroke="${mine || isEpic ? line : css('--c-line')}" stroke-width="${isEpic ? 2 : 1}"/>`
      + `<rect x="${n.x}" y="${n.y + 10}" width="4" height="${NODE_H - 20}" rx="2" fill="${line}"/>`
      + text(x, n.y + 21, tracker, 11, line, true)
      + text(idX, n.y + 21, id, 11, muted)
      + text(statusX, n.y + 21, ellipsis(issue.status.name, n.x + NODE_W - 12 - statusX, (t) => measure(t, 11, true)), 11, muted, true)
      + title.map((t, i) => text(x, n.y + 40 + i * 16, t, 12, css('--c-text'), mine, done ? ' text-decoration="line-through"' : '')).join('')
      + (p && label ? `<rect x="${x}" y="${n.y + 55}" width="${bar}" height="6" rx="3" fill="${css('--c-track')}"/>`
        + `<rect x="${x}" y="${n.y + 55}" width="${(bar * p.closed) / p.total}" height="6" rx="3" fill="${css('--c-green')}"/>`
        + text(x + bar + 8, n.y + 62, label, 11, muted) : '')
      + '</g>';
  };

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${-MARGIN} ${-MARGIN} ${w} ${h}" font-family="${esc(FONT)}">`
    + `<defs><marker id="a" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 8 4 0 8z" fill="${css('--c-red')}"/></marker></defs>`
    + `<rect x="${-MARGIN}" y="${-MARGIN}" width="${w}" height="${h}" fill="${css('--c-bg')}"/>`
    + `${boxes.join('')}${edges.join('')}${layout.nodes.map(card).join('')}</svg>`;
  return { svg, w, h };
}

/** PNG графа в поточній темі, удвічі щільніший за екран (великий — скільки дозволяє браузер). */
export async function graphPng(data: PngData): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d') as CanvasRenderingContext2D; // 2d є в кожному браузері
  const theme = getComputedStyle(document.documentElement);
  const { svg, w, h } = graphSvg(data, (name) => theme.getPropertyValue(name).trim(), (t, size, bold) => {
    g.font = `${bold ? '600 ' : ''}${size}px ${FONT}`;
    return g.measureText(t).width;
  });
  const failed = (): Error => new Error(tr('Не вдалося зробити PNG'));
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(failed());
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  const k = Math.min(2, MAX_SIDE / Math.max(w, h));
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  g.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(failed())), 'image/png'));
}
