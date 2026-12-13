import { describe, expect, it } from 'vitest';
import { square } from './fixtures.test-helper.ts';
import { layoutLabel, roomMapLabel, shapeLabel, textWidthEm } from './floor-label.ts';
import type { Point } from './types.ts';

describe('layoutLabel', () => {
  it('四角の中央に置き、上限の大きさを超えない', () => {
    const layout = layoutLabel('5301', square(0, 0, 400), { maxFont: 30 })!;
    expect(layout.fontSize).toBe(30);
    expect(layout.lines).toEqual([{ text: '5301', x: 200, y: 200 }]);
  });

  it('幅の狭い形では文字を小さくし、形の幅に収める', () => {
    const narrow: Point[] = [
      [0, 0],
      [60, 0],
      [60, 300],
      [0, 300],
    ];
    const layout = layoutLabel('WC\n(女)', narrow, { maxFont: 40 })!;
    expect(layout.lines.map((l) => l.text)).toEqual(['WC', '(女)']);
    const widest = Math.max(textWidthEm('WC'), textWidthEm('(女)'));
    expect(widest * layout.fontSize).toBeLessThanOrEqual(60);
    // 2 行は中心の上下に分かれる
    expect(layout.lines[0].y).toBeLessThan(150);
    expect(layout.lines[1].y).toBeGreaterThan(150);
  });

  it('縦長の形に全角 1 行なら縦書きにする', () => {
    const tall: Point[] = [
      [0, 0],
      [50, 0],
      [50, 200],
      [0, 200],
    ];
    const layout = layoutLabel('ラウンジ', tall, { maxFont: 40 })!;
    expect(layout.lines.map((l) => l.text)).toEqual(['ラ', 'ウ', 'ン', 'ジ']);
    expect(new Set(layout.lines.map((l) => l.x)).size).toBe(1);
    // 横書きでは 4 文字が幅 50 に入らないため、縦書きの方が大きい
    expect(layout.fontSize).toBeGreaterThan(50 / 4);
  });

  it('文字がなければ置かない。小さすぎる形でも下限より小さくしない', () => {
    expect(layoutLabel('', square(0, 0, 100), { maxFont: 30 })).toBeUndefined();
    expect(layoutLabel('\n', square(0, 0, 100), { maxFont: 30 })).toBeUndefined();
    expect(layoutLabel('多目的', square(0, 0, 4), { maxFont: 30, minFont: 6 })!.fontSize).toBe(6);
  });

  it('ひし形でも中心に置き、四角より小さくする', () => {
    const diamond: Point[] = [
      [100, 0],
      [200, 100],
      [100, 200],
      [0, 100],
    ];
    const inDiamond = layoutLabel('談話室', diamond, { maxFont: 100 })!;
    const inSquare = layoutLabel('談話室', square(0, 0, 200), { maxFont: 100 })!;
    expect(inDiamond.lines[0]).toMatchObject({ x: 100, y: 100 });
    expect(inDiamond.fontSize).toBeLessThan(inSquare.fontSize);
  });
});

describe('図の文字', () => {
  it('図形は種類ごとの既定の文字、label が空なら出さない', () => {
    expect(shapeLabel({ kind: 'stairs', polygon: [] })).toBe('階段');
    expect(shapeLabel({ kind: 'stairs', polygon: [], label: '東階段' })).toBe('東階段');
    expect(shapeLabel({ kind: 'void', polygon: [], label: '' })).toBe('');
    expect(shapeLabel({ kind: 'outline', polygon: [] })).toBe('');
  });

  it('部屋は mapLabel、なければ番号と室名を 2 行', () => {
    expect(roomMapLabel({ id: '8103', number: '8103', name: '演習室', polygon: [] })).toBe(
      '8103\n演習室',
    );
    expect(roomMapLabel({ id: 'wc', name: 'トイレ', mapLabel: 'WC', polygon: [] })).toBe('WC');
  });
});
