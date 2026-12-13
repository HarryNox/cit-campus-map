import { describe, expect, it } from 'vitest';
import { makeDetails, square } from '../lib/fixtures.test-helper.ts';
import type { Room } from '../lib/types.ts';
import {
  addVertex,
  buildRoom,
  isNearFirstVertex,
  makeRoomId,
  parseAliases,
  removeRoom,
  roomFields,
  upsertRoom,
  withFloor,
} from './model.ts';

describe('editor model', () => {
  it('頂点を整数にそろえ、同じ位置の連続は足さない', () => {
    const draft = addVertex(addVertex([], [1.4, 2.6]), [1.2, 3.4]);
    expect(draft).toEqual([[1, 3]]);
    expect(addVertex(draft, [10.5, 3])).toEqual([
      [1, 3],
      [11, 3],
    ]);
  });

  it('最初の頂点の近くで閉じる(3 点以上のとき)', () => {
    const draft = square(0, 0);
    expect(isNearFirstVertex(draft, [2, 1], 3)).toBe(true);
    expect(isNearFirstVertex(draft, [5, 5], 3)).toBe(false);
    expect(isNearFirstVertex(draft.slice(0, 2), [0, 0], 3)).toBe(false);
  });

  it('別名は読点・カンマで区切る', () => {
    expect(parseAliases('WC、 お手洗い,トイレ ,')).toEqual(['WC', 'お手洗い', 'トイレ']);
  });

  it('部屋 ID は番号、なければ連番', () => {
    expect(makeRoomId('8', '2', ' 8299 ', new Set())).toBe('8299');
    expect(makeRoomId('8', '2', '', new Set(['8-2-room1']))).toBe('8-2-room2');
  });

  it('入力から部屋を作る。番号と室名がどちらもなければエラー', () => {
    const room = buildRoom({ number: '', name: ' 準備室 ', aliases: 'a, b' }, square(0, 0), 'x');
    expect(room).toEqual({ id: 'x', name: '準備室', aliases: ['a', 'b'], polygon: square(0, 0) });
    expect(buildRoom({ number: '', name: '', aliases: '' }, square(0, 0), 'x')).toBeTypeOf(
      'string',
    );
    expect(buildRoom({ number: '1', name: '', aliases: '' }, square(0, 0).slice(0, 2), 'x')).toBe(
      '頂点を 3 つ以上置いてください',
    );
  });

  it('入力欄に戻せる', () => {
    expect(roomFields({ id: 'a', name: '室', aliases: ['x', 'y'], polygon: [] })).toEqual({
      number: '',
      name: '室',
      aliases: 'x, y',
    });
  });

  it('部屋の追加・置き換え・削除', () => {
    const a: Room = { id: 'a', name: 'A', polygon: square(0, 0) };
    const b: Room = { id: 'b', name: 'B', polygon: square(0, 0) };
    expect(upsertRoom([a], b)).toEqual([a, b]);
    expect(upsertRoom([a, b], { ...b, name: 'B2' })).toEqual([a, { ...b, name: 'B2' }]);
    // 番号を変えて ID が変わっても、元の部屋を置き換える
    expect(upsertRoom([a, b], { ...b, id: 'c' }, 'b')).toEqual([a, { ...b, id: 'c' }]);
    expect(removeRoom([a, b], 'a')).toEqual([b]);
  });

  it('階を差し替え、階構成の順に並べる', () => {
    const detail = makeDetails()[0];
    const floor = { id: '1', image: { src: 'x.webp', width: 1, height: 1 }, rooms: [] };
    const next = withFloor(detail, floor, ['1', '3']);
    expect(next.floors.map((f) => f.id)).toEqual(['1', '3']);
    expect(detail.floors.map((f) => f.id)).toEqual(['3']);
  });
});
