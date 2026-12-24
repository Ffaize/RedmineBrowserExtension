/** Камера графа і лінії між вузлами (чисті функції). */
import { NODE_H, NODE_W, type GraphNode } from '../../lib/issueGraph';

/** Зсув у пікселях екрана і масштаб. */
export interface View { x: number; y: number; k: number }
interface Size { w: number; h: number }

export const MIN_ZOOM = 0.15;
export const MAX_ZOOM = 2;
const MARGIN = 32;

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/** Увесь граф у вікні по центру; не дрібніше за minZoom (тоді видно верх, решта — перетягуванням). */
export function fitView(win: Size, graph: Size, minZoom = MIN_ZOOM): View {
  const k = clamp(Math.min((win.w - 2 * MARGIN) / graph.w, (win.h - 2 * MARGIN) / graph.h), minZoom, 1);
  return { k, x: Math.max(MARGIN, (win.w - graph.w * k) / 2), y: Math.max(MARGIN, (win.h - graph.h * k) / 2) };
}

/** Масштаб навколо точки екрана: вона лишається на місці. */
export function zoomAt(v: View, x: number, y: number, factor: number): View {
  const k = clamp(v.k * factor, MIN_ZOOM, MAX_ZOOM);
  return { k, x: x - ((x - v.x) * k) / v.k, y: y - ((y - v.y) * k) / v.k };
}

/** Лінія між вузлами: у сусідню колонку — зліва направо, інакше — дугою праворуч. */
export function edgePath(a: GraphNode, b: GraphNode): { d: string; mx: number; my: number } {
  const x1 = a.x + NODE_W;
  const y1 = a.y + NODE_H / 2;
  const y2 = b.y + NODE_H / 2;
  const forward = b.x >= x1;
  const x2 = forward ? b.x : b.x + NODE_W;
  const c1 = forward ? (x1 + x2) / 2 : Math.max(x1, x2) + 48;
  // Середина кубічної кривої: (p1 + 3c + 3c + p2) / 8
  return { d: `M${x1} ${y1} C${c1} ${y1} ${c1} ${y2} ${x2} ${y2}`, mx: (x1 + 6 * c1 + x2) / 8, my: (y1 + y2) / 2 };
}
