import { describe, expect, it } from 'vitest';
import { makeCampus, makeDetails, square } from './fixtures.test-helper.ts';
import type { BuildingDetail, Campus } from './types.ts';
import { polygonProblems, validateData } from './validate.ts';

function run(
  edit: (campus: Campus, buildings: Record<string, BuildingDetail>) => void = () => {},
  imageExists: (src: string) => boolean = () => true,
) {
  const campus = makeCampus();
  const buildings = Object.fromEntries(makeDetails().map((d) => [d.building, d]));
  edit(campus, buildings);
  const issues = validateData({ campus, buildings, imageExists });
  return {
    errors: issues.filter((i) => i.level === 'error').map((i) => i.message),
    warnings: issues.filter((i) => i.level === 'warning').map((i) => i.message),
  };
}

describe('validateData', () => {
  it('正しいデータでは問題なし', () => {
    expect(run()).toEqual({ errors: [], warnings: [] });
  });

  it('部屋番号の重複(表記ゆれも同じ番号とみなす)', () => {
    const { errors } = run((_, b) => {
      b['8'].floors[0].rooms.push({ id: 'x', number: '５３０１', polygon: square(30, 0) });
    });
    expect(errors.some((e) => e.includes('部屋番号 "５３０１"') && e.includes('重複'))).toBe(true);
  });

  it('部屋 ID の重複', () => {
    const { errors } = run((_, b) => {
      b['8'].floors[0].rooms.push({ id: '5301', name: '別の部屋', polygon: square(30, 0) });
    });
    expect(errors.some((e) => e.includes('部屋 ID "5301"'))).toBe(true);
  });

  it('番号も室名もない部屋', () => {
    const { errors } = run((_, b) => {
      b['8'].floors[0].rooms.push({ id: 'blank', polygon: square(30, 0) });
    });
    expect(errors).toContain('部屋番号と室名のどちらもありません');
  });

  it('多角形の不正: 頂点不足・面積 0・交差・はみ出し', () => {
    const { errors } = run((_, b) => {
      const rooms = b['8'].floors[0].rooms;
      rooms[0].polygon = [
        [0, 0],
        [10, 0],
      ];
      rooms[1].polygon = [
        [0, 0],
        [10, 10],
        [20, 20],
      ];
      // 面積が 0 にならない形の交差(8 の字)
      rooms[2].polygon = [
        [0, 0],
        [20, 10],
        [20, 0],
        [0, 20],
      ];
      rooms.push({ id: 'far', name: '外', polygon: square(95, 95) });
    });
    expect(errors.some((e) => e.includes('3 個以上必要'))).toBe(true);
    expect(errors).toContain('面積が 0 です');
    expect(errors).toContain('辺が交差しています');
    expect(errors).toContain('背景画像の範囲からはみ出しています');
  });

  it('頂点が数値でない', () => {
    expect(
      polygonProblems([
        [0, 0],
        [1, Number.NaN],
        [2, 2],
      ])[0],
    ).toContain('数値ではありません');
    expect(polygonProblems('x')).toEqual(['多角形が配列ではありません']);
  });

  it('参照切れ: 建物・階・画像・出典', () => {
    const { errors } = run(
      (c, b) => {
        b['8'].floors.push({
          id: '9',
          image: { src: 'floors/none.webp', width: 10, height: 10 },
          rooms: [],
        });
        b['8'].sources.push('unknown');
        b['99'] = { ...b['8'], building: '99' };
        c.map.sources.push('missing');
      },
      (src) => src !== 'floors/none.webp',
    );
    expect(errors).toContain('階 "9" が campus.json の 8号館 の階構成にありません');
    expect(errors).toContain('背景画像 "floors/none.webp" が public/ にありません');
    expect(errors).toContain('出典 "unknown" が campus.json の sources にありません');
    expect(errors).toContain('建物 "99" が campus.json にありません');
    expect(errors).toContain('出典 "missing" が sources にありません');
  });

  it('ファイル名と building の不一致', () => {
    const { errors } = run((_, b) => {
      b['5'].building = '8';
    });
    expect(errors.some((e) => e.includes('ファイル名と一致しません'))).toBe(true);
  });

  it('建物 ID の重複と日付の形式', () => {
    const { errors } = run((c) => {
      c.buildings.push({ ...c.buildings[0] });
      c.lastVerified = '2026/12/13';
    });
    expect(errors).toContain('建物 ID "5" が重複しています');
    expect(errors).toContain('lastVerified が YYYY-MM-DD の形式ではありません');
  });

  it('部屋番号が「号館+階」の規則に合わなければ警告', () => {
    const { errors, warnings } = run((_, b) => {
      b['5'].floors[0].rooms.push({ id: '5101', number: '5101', polygon: square(30, 0) });
    });
    expect(errors).toEqual([]);
    expect(warnings).toEqual(['部屋番号が「号館+階」(53..)の規則に合いません']);
  });
});
