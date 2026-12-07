import { en } from './en';
import { ja } from './ja';
import type { Copy, Lang, PageId } from './types';

export type { Copy, Lang, PageId, Lines, PubId, ProjectId } from './types';

const copies: Record<Lang, Copy> = { ja, en };

export function getCopy(lang: Lang): Copy {
  return copies[lang];
}

export function pagePath(lang: Lang, page: PageId): string {
  const prefix = lang === 'ja' ? '' : '/en';
  return page === 'home' ? `${prefix}/` : `${prefix}/${page}/`;
}
