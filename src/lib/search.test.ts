import { describe, expect, it } from 'vitest';
import { makeCampus, makeDetails } from './fixtures.test-helper.ts';
import { normalizeText } from './normalize.ts';
import { buildSearchIndex, search, type SearchResult } from './search.ts';

describe('normalizeText', () => {
  it.each([
    '5301',
    '５３０１',
    '5-301',
    '5 301',
    '５－３０１',
    '5ー301',
    ' 5　301 ',
    '5‐301',
    '5−301',
  ])('「%s」を 5301 にそろえる', (input) => {
    expect(normalizeText(input)).toBe('5301');
  });

  it('室名の長音は残す', () => {
    expect(normalizeText('コンピュータ演習室')).toBe('コンピュータ演習室');
  });

  it('ひらがな・半角カナ・全角英字・大文字をそろえる', () => {
    expect(normalizeText('こんぴゅーた')).toBe('コンピュータ');
    expect(normalizeText('ｺﾝﾋﾟｭｰﾀ')).toBe('コンピュータ');
    expect(normalizeText('ＷＣ')).toBe('wc');
  });
});

describe('search', () => {
  const campus = makeCampus();
  const index = buildSearchIndex(campus, makeDetails());
  const ids = (results: SearchResult[]) =>
    results.map((r) =>
      r.entry.kind === 'room' ? r.entry.room.id : `building:${r.entry.building.id}`,
    );

  it.each(['5301', '５３０１', '5-301', '5 301'])('「%s」で 5301 が完全一致する', (q) => {
    const outcome = search(q, index, campus);
    expect(outcome.exact?.room.id).toBe('5301');
    expect(outcome.exact?.building.id).toBe('5');
    expect(outcome.exact?.floorId).toBe('3');
    expect(ids(outcome.results)[0]).toBe('5301');
  });

  it('番号の前方一致で候補を返し、完全一致は返さない', () => {
    const outcome = search('530', index, campus);
    expect(ids(outcome.results)).toEqual(['5301', '5302']);
    expect(outcome.exact).toBeUndefined();
  });

  it('室名の部分一致', () => {
    expect(ids(search('演習室', index, campus).results)).toEqual(['8103']);
    expect(ids(search('こんぴゅーた', index, campus).results)).toEqual(['8103']);
  });

  it('番号のない部屋を室名と別名で探せる', () => {
    expect(ids(search('講師控室', index, campus).results)).toEqual(['8-1-lecturers']);
    expect(ids(search('お手洗い', index, campus).results)).toEqual(['5-3-wc']);
    expect(ids(search('ｗｃ', index, campus).results)).toEqual(['5-3-wc']);
  });

  it('建物名と別名でも探せる。対象外の建物は出さない', () => {
    expect(ids(search('５号館', index, campus).results)).toEqual(['building:5']);
    expect(ids(search('千葉工大会館', index, campus).results)).toEqual(['building:1']);
    expect(search('寮', index, campus).results).toEqual([]);
  });

  it('空の入力は結果なし', () => {
    const outcome = search('  　', index, campus);
    expect(outcome.normalized).toBe('');
    expect(outcome.results).toEqual([]);
  });

  it('見つからない番号で、データのない建物を推測する', () => {
    const outcome = search('1101', index, campus);
    expect(outcome.results).toEqual([]);
    expect(outcome.hint).toMatchObject({ floorId: '1', hasData: false });
    expect(outcome.hint?.building.id).toBe('1');
  });

  it('データのある建物の存在しない番号は、その建物を示す', () => {
    const outcome = search('5999', index, campus);
    expect(outcome.results).toEqual([]);
    expect(outcome.hint).toMatchObject({ hasData: true, floorId: undefined });
  });

  it('規則に合わない番号は推測しない', () => {
    expect(search('0000', index, campus).hint).toBeUndefined();
    expect(search('abc', index, campus).hint).toBeUndefined();
  });
});
