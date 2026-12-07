import { describe, expect, it } from 'vitest';
import { getCopy, pagePath } from '../../src/i18n';
import { publications } from '../../src/data/publications';

// 値を型名に置き換えた構造。文字列の配列（Lines など）は長さを比べず、オブジェクトの配列は長さも比べる。
function shape(v: unknown): unknown {
  if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return 'string[]';
  if (Array.isArray(v)) return { array: v.length, items: v.map(shape) };
  if (v !== null && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)]));
  }
  return typeof v;
}

function allStrings(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (Array.isArray(v)) return v.flatMap(allStrings);
  if (v !== null && typeof v === 'object') return Object.values(v).flatMap(allStrings);
  return [];
}

describe('i18n', () => {
  it('ja と en のキー構造が一致する', () => expect(shape(getCopy('en'))).toEqual(shape(getCopy('ja'))));
  it('pagePath', () => {
    expect(pagePath('ja', 'home')).toBe('/');
    expect(pagePath('ja', 'publications')).toBe('/publications/');
    expect(pagePath('en', 'home')).toBe('/en/');
    expect(pagePath('en', 'projects')).toBe('/en/projects/');
  });
  it('日本語の文言は句点で終わらない', () => {
    for (const s of allStrings(getCopy('ja'))) expect(s.endsWith('。')).toBe(false);
  });
  it('場面の改行位置', () => {
    expect(getCopy('ja').home.work.title).toEqual(['SRAM の', '回路設計・検証・レイアウト']);
    expect(getCopy('ja').home.research.title).toEqual(['IEEE 論文 5本（筆頭 3本）']);
    expect(getCopy('en').home.research.title).toEqual(['5 IEEE papers', '3 as first author']);
  });
  it.each(['ja', 'en'] as const)('%s の配列の長さと空文字列', (lang) => {
    const c = getCopy(lang);
    expect(c.home.facts).toHaveLength(3);
    expect(c.awards).toHaveLength(4);
    expect(c.experience.skills).toHaveLength(6);
    for (const s of allStrings(c)) expect(s.length).toBeGreaterThan(0);
  });
  it('論文は5本で筆頭は3本', () => {
    expect(publications).toHaveLength(5);
    expect(publications.filter((p) => p.first)).toHaveLength(3);
  });
});
