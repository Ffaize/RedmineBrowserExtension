import { Fragment, createElement, type ReactNode } from 'react';
import { translate } from '../lib/i18n';

/** Як `tr`, але підстановки — будь-які React-вузли (для тексту в JSX). */
export function trx(key: string, ...args: ReactNode[]): ReactNode {
  const parts = translate(key).split(/\{(\d+)\}/);
  return createElement(Fragment, null, ...parts.map((p, i) => (i % 2 === 1 ? args[Number(p)] : p)));
}
