import type { ReactElement } from 'react';
import type { ActionIcon } from '../lib/taskActions';
import { Check, Clock, Flag, Flask, Pause, Play, Review, Send, Undo } from './icons';

type IconFn = (p: { size?: number; className?: string }) => ReactElement;

/** Іконки екшенів тасок (ключ зберігається в налаштуваннях). */
export const ACTION_ICON: Record<ActionIcon, IconFn> = {
  play: Play,
  review: Review,
  test: Flask,
  log: Clock,
  check: Check,
  pause: Pause,
  send: Send,
  flag: Flag,
  undo: Undo,
};
