import { describe, expect, it } from 'vitest';
import {
  boundingBox,
  isSelfIntersecting,
  pointInPolygon,
  representativePoint,
  signedArea,
  toSvgPath,
} from './geometry.ts';
import type { Point } from './types.ts';

const square: Point[] = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
];
// 中央が欠けたコの字
const cShape: Point[] = [
  [0, 0],
  [30, 0],
  [30, 10],
  [10, 10],
  [10, 20],
  [30, 20],
  [30, 30],
  [0, 30],
];

describe('geometry', () => {
  it('面積と外接矩形', () => {
    expect(Math.abs(signedArea(square))).toBe(100);
    expect(boundingBox(cShape)).toEqual({ x: 0, y: 0, width: 30, height: 30 });
  });

  it('内外判定', () => {
    expect(pointInPolygon([5, 5], square)).toBe(true);
    expect(pointInPolygon([15, 5], square)).toBe(false);
    expect(pointInPolygon([20, 15], cShape)).toBe(false);
  });

  it('代表点は凹んだ形でも内側にある', () => {
    expect(representativePoint(square)).toEqual([5, 5]);
    expect(pointInPolygon(representativePoint(cShape), cShape)).toBe(true);
  });

  it('自己交差の検出', () => {
    expect(isSelfIntersecting(square)).toBe(false);
    expect(isSelfIntersecting(cShape)).toBe(false);
    expect(
      isSelfIntersecting([
        [0, 0],
        [10, 10],
        [10, 0],
        [0, 10],
      ]),
    ).toBe(true);
  });

  it('穴のある SVG パス', () => {
    expect(
      toSvgPath([
        square,
        [
          [2, 2],
          [4, 2],
          [4, 4],
        ],
      ]),
    ).toBe('M0,0L10,0L10,10L0,10ZM2,2L4,2L4,4Z');
  });
});
