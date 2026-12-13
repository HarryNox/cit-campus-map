import { describe, expect, it } from 'vitest';
import { formatDataJson } from './json-format.ts';

describe('formatDataJson', () => {
  it('読み戻すと同じ値になる', () => {
    const value = {
      a: [1, 2],
      b: { c: 'x', d: null },
      e: [
        [1, 2],
        [3, 4],
      ],
      f: [],
    };
    expect(JSON.parse(formatDataJson(value))).toEqual(value);
  });

  it('座標と短いオブジェクトを 1 行にまとめ、undefined を省く', () => {
    const text = formatDataJson({
      floors: [{ id: '1', label: '1階' }],
      polygon: [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
      name: undefined,
    });
    expect(text).toBe(
      '{\n  "floors": [\n    { "id": "1", "label": "1階" }\n  ],\n  "polygon": [[0, 0], [10, 0], [10, 10]]\n}\n',
    );
  });

  it('長い座標の並びは 1 点 1 行にする', () => {
    const polygon = Array.from({ length: 20 }, (_, i) => [i * 100, i * 100]);
    expect(formatDataJson({ polygon }).split('\n')).toHaveLength(20 + 5);
  });
});
