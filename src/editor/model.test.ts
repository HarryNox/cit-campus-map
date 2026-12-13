import { describe, expect, it } from 'vitest';
import { makeDetails, square } from '../lib/fixtures.test-helper.ts';
import type { GraphNode, Room, RouteGraphData } from '../lib/types.ts';
import {
  addEdge,
  addNode,
  addVertex,
  connectShaft,
  hitNode,
  makeNodeId,
  nearestRoom,
  removeEdge,
  removeNode,
  updateEdge,
  updateNode,
  buildRoom,
  isNearFirstVertex,
  makeRoomId,
  parseAliases,
  removeRoom,
  roomFields,
  upsertRoom,
  withFloor,
  buildShape,
  emptyFloor,
  removeShape,
  shapeFields,
  upsertShape,
} from './model.ts';

const F = { kind: 'room', mapLabel: '' } as const;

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
    const room = buildRoom(
      { ...F, number: '', name: ' 準備室 ', aliases: 'a, b' },
      square(0, 0),
      'x',
    );
    expect(room).toEqual({ id: 'x', name: '準備室', aliases: ['a', 'b'], polygon: square(0, 0) });
    expect(buildRoom({ ...F, number: '', name: '', aliases: '' }, square(0, 0), 'x')).toBeTypeOf(
      'string',
    );
    expect(
      buildRoom({ ...F, number: '1', name: '', aliases: '' }, square(0, 0).slice(0, 2), 'x'),
    ).toBe('頂点を 3 つ以上置いてください');
  });

  it('入力欄に戻せる', () => {
    expect(roomFields({ id: 'a', name: '室', aliases: ['x', 'y'], polygon: [] })).toEqual({
      number: '',
      name: '室',
      aliases: 'x, y',
      kind: 'room',
      mapLabel: '',
    });
  });

  it('部屋の種類と図の文字(\\n は改行)', () => {
    const room = buildRoom(
      { number: '', name: 'トイレ（女）', aliases: '', kind: 'toilet', mapLabel: 'WC\\n(女)' },
      square(0, 0),
      'wc',
    );
    expect(room).toMatchObject({ kind: 'toilet', mapLabel: 'WC\n(女)' });
    expect(roomFields(room as Room)).toMatchObject({ kind: 'toilet', mapLabel: 'WC\\n(女)' });
  });

  it('図形を作る・入力欄に戻す。文字なしは label を空にする', () => {
    const stairs = buildShape({ kind: 'stairs', label: ' 東階段 ', noLabel: false }, square(0, 0));
    expect(stairs).toEqual({ kind: 'stairs', polygon: square(0, 0), label: '東階段' });
    expect(buildShape({ kind: 'void', label: '', noLabel: false }, square(0, 0))).toEqual({
      kind: 'void',
      polygon: square(0, 0),
    });
    const hidden = buildShape({ kind: 'other', label: 'x', noLabel: true }, square(0, 0));
    expect(hidden).toEqual({ kind: 'other', polygon: square(0, 0), label: '' });
    expect(shapeFields(hidden as never)).toEqual({ kind: 'other', label: '', noLabel: true });
    expect(buildShape({ kind: 'other', label: '', noLabel: false }, square(0, 0).slice(0, 2))).toBe(
      '頂点を 3 つ以上置いてください',
    );
  });

  it('図形の追加(外形は先頭)・置き換え・削除', () => {
    const corridor = { kind: 'corridor' as const, polygon: square(0, 0) };
    const outline = { kind: 'outline' as const, polygon: square(0, 0, 50) };
    const stairs = { kind: 'stairs' as const, polygon: square(5, 5) };
    let shapes = upsertShape([], corridor);
    shapes = upsertShape(shapes, outline);
    shapes = upsertShape(shapes, stairs);
    expect(shapes).toEqual([outline, corridor, stairs]);
    expect(upsertShape(shapes, { ...stairs, label: '西階段' }, 2)[2].label).toBe('西階段');
    expect(removeShape(shapes, 1)).toEqual([outline, stairs]);
  });

  it('図のない階は、決めた大きさで空の図を作る', () => {
    expect(emptyFloor('2', { width: 800, height: 600 })).toEqual({
      id: '2',
      width: 800,
      height: 600,
      shapes: [],
      rooms: [],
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
    const floor = { id: '1', width: 1, height: 1, rooms: [] };
    const next = withFloor(detail, floor, ['1', '3']);
    expect(next.floors.map((f) => f.id)).toEqual(['1', '3']);
    expect(detail.floors.map((f) => f.id)).toEqual(['3']);
  });
});

describe('editor model(経路網)', () => {
  const node = (id: string, extra: Partial<GraphNode> = {}): GraphNode => ({
    id,
    kind: 'corridor',
    building: '5',
    floor: '1',
    x: 0,
    y: 0,
    ...extra,
  });

  it('ノードの ID は種類と場所から作り、重複を避ける', () => {
    expect(makeNodeId('corridor', { building: '5', floor: '3' }, new Set(['5-3-c1']))).toBe(
      '5-3-c2',
    );
    expect(makeNodeId('outdoor', {}, new Set())).toBe('o-1');
    expect(makeNodeId('entrance', { building: '1' }, new Set())).toBe('1-en1');
  });

  it('扉を置いた位置の部屋(中になければ最も近い部屋)', () => {
    const rooms = makeDetails()[0].floors[0].rooms;
    expect(nearestRoom(rooms, [15, 5])?.id).toBe('5302');
    expect(nearestRoom(rooms, [26, 14])?.id).toBe('5-3-wc');
  });

  it('エッジの種類はノードから決め、結べない組は理由を返す', () => {
    const graph: RouteGraphData = {
      nodes: [
        node('a'),
        node('b', { x: 10 }),
        node('s1', { kind: 'stairs', shaft: 'x' }),
        node('s3', { kind: 'stairs', shaft: 'x', floor: '3' }),
        node('o', { kind: 'outdoor', building: undefined, floor: undefined }),
        node('en', { kind: 'entrance', campus: [1, 1] }),
      ],
      edges: [],
    };
    const g1 = addEdge(graph, 'a', 'b');
    expect(typeof g1).toBe('object');
    expect((g1 as RouteGraphData).edges).toEqual([{ from: 'a', to: 'b', kind: 'walk' }]);
    expect(addEdge(g1 as RouteGraphData, 'b', 'a')).toBe('すでに結ばれています');
    expect((addEdge(graph, 's1', 's3') as RouteGraphData).edges[0].kind).toBe('stairs');
    expect((addEdge(graph, 'o', 'en') as RouteGraphData).edges[0].kind).toBe('outdoor');
    expect(typeof addEdge(graph, 'o', 'a')).toBe('string');
  });

  it('縦穴を上下の階で結ぶ(すでにある組は足さない)', () => {
    const graph: RouteGraphData = {
      nodes: [
        node('s1', { kind: 'stairs', shaft: 'x' }),
        node('s2', { kind: 'stairs', shaft: 'x', floor: '2' }),
        node('s3', { kind: 'stairs', shaft: 'x', floor: '3' }),
      ],
      edges: [{ from: 's2', to: 's1', kind: 'stairs' }],
    };
    const next = connectShaft(graph, '5', 'x', ['1', '2', '3']);
    expect(next.edges).toEqual([
      { from: 's2', to: 's1', kind: 'stairs' },
      { from: 's2', to: 's3', kind: 'stairs' },
    ]);
  });

  it('ノードを消すとつながるエッジも消え、属性の undefined は消す', () => {
    let graph: RouteGraphData = {
      nodes: [node('a', { name: '東口' }), node('b')],
      edges: [{ from: 'a', to: 'b', kind: 'walk' }],
    };
    graph = updateNode(graph, 'a', { name: undefined, estimated: true });
    expect(graph.nodes[0]).toEqual({ ...node('a'), estimated: true });
    graph = updateEdge(graph, 'b', 'a', { closed: true });
    expect(graph.edges[0].closed).toBe(true);
    expect(removeNode(graph, 'a')).toEqual({ nodes: [node('b')], edges: [] });
    expect(removeEdge(graph, 'a', 'b').edges).toEqual([]);
    expect(addNode(graph, node('c')).nodes).toHaveLength(3);
  });

  it('クリックに最も近いノード', () => {
    const nodes = [
      { id: 'a', at: [0, 0] as [number, number] },
      { id: 'b', at: [5, 0] as [number, number] },
    ];
    expect(hitNode(nodes, [4, 0], 3)).toBe('b');
    expect(hitNode(nodes, [20, 0], 3)).toBeUndefined();
  });
});
