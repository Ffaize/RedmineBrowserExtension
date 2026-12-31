import type { ReactElement, ReactNode } from 'react';

interface Arc {
  hours: number;
  color: string;
}

/**
 * Кільце годин: повне коло — `full` годин, кожен запис — окремий шматок, відсутність — у кінці кола.
 * Понад норму — коло ділиться на все залоговане, щоб шматки не заходили один на одного.
 */
export function DayRing({ full, parts, away = 0, done = false, size = 128, width = 13, label, children }: {
  full: number; parts: readonly number[]; away?: number; done?: boolean; size?: number; width?: number; label: string; children?: ReactNode;
}): ReactElement {
  const radius = (size - width) / 2;
  const length = 2 * Math.PI * radius;
  const logged = parts.reduce((a, h) => a + h, 0);
  const total = Math.max(full, logged + away, 0.01);
  const colors = done ? ['var(--c-done)', 'var(--c-done-2)'] : ['var(--c-accent)', 'var(--c-accent-2)'];
  const arcs: Arc[] = parts.map((hours, i) => ({ hours, color: colors[i % 2] as string }));
  // Порожній проміжок (ще не залоговано) відсуває відсутність у кінець кола
  if (away > 0) arcs.push({ hours: total - logged - away, color: '' }, { hours: away, color: 'var(--c-away)' });
  const gap = arcs.length > 1 ? 3 : 0;
  const starts = arcs.map((_, i) => arcs.slice(0, i).reduce((a, x) => a + x.hours, 0));
  const center = size / 2;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg role="img" aria-label={label} width={size} height={size} viewBox={`0 0 ${size} ${size}`} fill="none" strokeWidth={width} className="anim-ring-in block -rotate-90">
        <circle cx={center} cy={center} r={radius} stroke="var(--c-track)" />
        {arcs.map((a, i) => {
          const dash = Math.max(0, (a.hours / total) * length - gap);
          return a.color !== '' && a.hours > 0 && (
            <circle
              key={i} cx={center} cy={center} r={radius} stroke={a.color} className="transition-[stroke-dasharray,stroke-dashoffset] duration-500 ease-out"
              strokeDasharray={`${dash} ${length - dash}`} strokeDashoffset={-((starts[i] as number) / total) * length}
            />
          );
        })}
      </svg>
      {children && <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5">{children}</div>}
    </div>
  );
}
