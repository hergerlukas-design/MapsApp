import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dictionaries, translator } from '../i18n.js';

const sources = readdirSync('src', { recursive: true })
  .filter((f) => /\.jsx?$/.test(f) && !/__tests__|i18n\.js/.test(f))
  .map((f) => readFileSync(`src/${f}`, 'utf8'))
  .join('\n');

describe('translations', () => {
  it('has the same keys and placeholders in every language', () => {
    const { de, en } = dictionaries;
    expect(Object.keys(en).sort()).toEqual(Object.keys(de).sort());
    const holes = (s) => (s.match(/\{\w+\}/g) ?? []).sort();
    Object.keys(de).forEach((k) => expect(holes(en[k]), k).toEqual(holes(de[k])));
  });

  it('defines every key the code asks for', () => {
    const used = [...sources.matchAll(/\bt\('([\w.]+)'/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(50);
    used.forEach((k) => expect(dictionaries.de, k).toHaveProperty([k]));
  });

  it('contains no dead keys', () => {
    const dynamic = /^(error|gps|view|paint|avoid|category)\./;
    const dead = Object.keys(dictionaries.de).filter((k) => !dynamic.test(k) && !new RegExp(`['"]${k}['"]`).test(sources));
    expect(dead).toEqual([]);
  });

  it('fills in placeholders', () => {
    expect(translator('de')('via', { name: 'A100' })).toBe('über A100');
    expect(translator('en')('missing.key')).toBe('missing.key');
  });
});
