import { describe, expect, it } from 'vitest';
import { describeRoute, explainElevatorFailure, placeNames } from './directions.ts';
import { addUpperFloorsToBuilding1, makeRoutingFixture } from './fixtures.test-helper.ts';
import {
  buildRouteGraph,
  estimateMinutes,
  findRoute,
  formatEndpoint,
  parseEndpoint,
  type Endpoint,
  type RouteMode,
} from './graph.ts';
import type { RouteGraphData } from './types.ts';

const room = (id: string): Endpoint => ({ kind: 'room', room: id });

function setup(edit: (graph: RouteGraphData) => void = () => {}, upperFloors = false) {
  const fixture = makeRoutingFixture();
  if (upperFloors) addUpperFloorsToBuilding1(fixture);
  edit(fixture.graph);
  const graph = buildRouteGraph(fixture.graph, fixture.campus, fixture.details);
  const names = placeNames(fixture.campus, fixture.details, fixture.graph);
  const route = (from: Endpoint, to: Endpoint, mode: RouteMode = 'stairs') =>
    findRoute(graph, from, to, mode);
  return { graph, names, route };
}

describe('findRoute', () => {
  it('同じ階の隣の部屋: 廊下を通る最短経路', () => {
    const { route } = setup();
    const result = route(room('5301'), room('5302'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.path.nodes).toEqual(['5-3-d-5301', '5-3-c1', '5-3-c2', '5-3-d-5302']);
    // 0.5 m + 1 m + 0.5 m
    expect(result.path.distance).toBeCloseTo(2);
  });

  it('階をまたぐ: 階段モードは階段を使う', () => {
    const { route } = setup();
    const result = route(room('5301'), room('5101'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.path.nodes).toContain('5-3-s');
    expect(result.path.nodes).toContain('5-1-s');
    expect(result.path.arcs.some((a) => a.edge.kind === 'stairs')).toBe(true);
  });

  it('エレベーターモードでは stairs エッジを使わず、エレベーターを通る', () => {
    const { route } = setup();
    const result = route(room('5301'), room('5101'), 'elevator');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.path.arcs.some((a) => a.edge.kind === 'stairs')).toBe(false);
    expect(result.path.nodes).toContain('5-3-ev');
    expect(result.path.nodes).toContain('5-1-ev');
  });

  it('建物間: 入口から屋外を通って別の建物の部屋へ', () => {
    const { route } = setup();
    const result = route(room('5301'), room('8101'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const kinds = result.path.arcs.map((a) => a.edge.kind);
    expect(kinds.filter((k) => k === 'outdoor')).toHaveLength(2);
    expect(result.path.nodes.slice(-4)).toEqual(['8-1-en', '8-1-c2', '8-1-c1', '8-1-d-8101']);
    // 屋外は全体図の座標で測る: (20,30)→(40,40)→(55,30)
    const outdoor = result.path.arcs
      .filter((a) => a.edge.kind === 'outdoor')
      .reduce((s, a) => s + a.distance, 0);
    expect(outdoor).toBeCloseTo(Math.hypot(20, 10) + Math.hypot(15, 10));
  });

  it('建物を目的地にすると入口まで案内する(図のない建物)', () => {
    const { route } = setup();
    const result = route(room('8101'), { kind: 'building', building: '1' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.path.nodes[result.path.nodes.length - 1]).toBe('1-en');
  });

  it('エレベーターがなく到達できないときは理由を返す', () => {
    const { route, graph, names } = setup((g) => {
      g.nodes = g.nodes.filter((n) => n.kind !== 'elevator');
      g.edges = g.edges.filter((e) => !e.from.includes('-ev') && !e.to.includes('-ev'));
    });
    const result = route(room('5301'), room('8101'), 'elevator');
    expect(result).toMatchObject({ ok: false, reason: 'elevator' });
    if (result.ok || result.reason !== 'elevator') return;
    const reasons = explainElevatorFailure(graph, result.stairsPath, names);
    expect(reasons).toEqual([expect.stringContaining('5号館にはエレベーターの情報がありません')]);
    // 階段モードなら行ける
    expect(route(room('5301'), room('8101'), 'stairs').ok).toBe(true);
  });

  it('段差のあるエッジはエレベーターモードで通らない', () => {
    const { route } = setup((g) => {
      const e = g.edges.find((x) => x.from === '5-1-en' && x.to === '5-1-c4')!;
      e.steps = true;
    });
    expect(route(room('5101'), room('8101'), 'stairs').ok).toBe(true);
    expect(route(room('5101'), room('8101'), 'elevator')).toMatchObject({
      ok: false,
      reason: 'elevator',
    });
  });

  it('通行不可のエッジしかないときは到達不能', () => {
    const { route } = setup((g) => {
      g.edges.find((e) => e.from === 'o-1' && e.to === '8-1-en')!.closed = true;
    });
    expect(route(room('5301'), room('8101'))).toEqual({ ok: false, reason: 'unreachable' });
    expect(route(room('5301'), room('8101'), 'elevator')).toEqual({
      ok: false,
      reason: 'unreachable',
    });
  });

  it('出発地と目的地が同じ', () => {
    const { route } = setup();
    expect(route(room('5301'), room('5301'))).toEqual({ ok: false, reason: 'same' });
  });

  it('経路網にない部屋・建物', () => {
    const { route } = setup();
    expect(route(room('9999'), room('5301'))).toEqual({
      ok: false,
      reason: 'no-data',
      which: ['from'],
    });
    expect(route(room('5301'), { kind: 'building', building: '6' })).toEqual({
      ok: false,
      reason: 'no-data',
      which: ['to'],
    });
  });
});

describe('describeRoute', () => {
  it('階ごとの区間と「… → 東階段で1階へ → …」の要約', () => {
    const { route, graph, names } = setup();
    const result = route(room('5301'), room('8101'));
    if (!result.ok) throw new Error('経路が出ない');
    const d = describeRoute(graph, result.path, room('5301'), room('8101'), names);
    expect(
      d.legs.map((l) => (l.kind === 'floor' ? `${l.building}-${l.floor}` : 'outdoor')),
    ).toEqual(['5-3', '5-1', 'outdoor', '8-1']);
    expect(d.summary).toBe('5号館3階 5301 → 東階段で1階へ → 南口 → 屋外 → 8号館 北口 → 8101');
    expect(d.steps.map((s) => [s.title, s.text, s.leg])).toEqual([
      ['5号館 3階', '5301 を出て、東階段へ（約 5 m）', 0],
      ['5号館', '東階段で 1階へ下りる', 1],
      ['5号館 1階', '南口へ', 1],
      ['屋外', '5号館 南口から外に出て、8号館 北口へ（約 40 m）', 2],
      ['8号館 1階', '北口から入り、8101 に着く（約 5 m）', 3],
    ]);
  });

  it('同じ階の経路は 1 区間', () => {
    const { route, graph, names } = setup();
    const result = route(room('5302'), room('5-3-wc'));
    if (!result.ok) throw new Error('経路が出ない');
    const d = describeRoute(graph, result.path, room('5302'), room('5-3-wc'), names);
    expect(d.legs).toHaveLength(1);
    expect(d.summary).toBe('5号館3階 5302 → トイレ（男）');
  });

  it('図のない建物へは入口までで、中の経路がないことを伝える', () => {
    const { route, graph, names } = setup();
    const to: Endpoint = { kind: 'building', building: '1' };
    const result = route(room('8101'), to);
    if (!result.ok) throw new Error('経路が出ない');
    const d = describeRoute(graph, result.path, room('8101'), to, names);
    expect(d.summary).toBe('8号館1階 8101 → 北口 → 屋外 → 1号館 入口');
    expect(d.steps[d.steps.length - 1].text).toContain('建物の中の経路データはまだありません');
  });
});

describe('現在地に近い入口からの経路(here)', () => {
  const here = (node: string): Endpoint => ({ kind: 'here', node });

  it('入口ノードを出発点にして、屋外から別の建物へ', () => {
    const { graph, names, route } = setup();
    const result = route(here('5-1-en'), room('8101'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.path.nodes[0]).toBe('5-1-en');
    const directions = describeRoute(graph, result.path, here('5-1-en'), room('8101'), names);
    // 建物の中から出るのではなく、入口の前から歩き始める
    expect(directions.steps[0].text).toMatch(/^5号館 南口の前から、8号館 北口へ/);
    expect(directions.summary).toMatch(/^5号館 南口 → 屋外 → 8号館 北口/);
  });

  it('入口から同じ建物の部屋へは、入口から入る', () => {
    const { graph, names, route } = setup();
    const result = route(here('5-1-en'), room('5101'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const directions = describeRoute(graph, result.path, here('5-1-en'), room('5101'), names);
    expect(directions.steps[0].text).toMatch(/^南口から入り、5101 に着く/);
  });

  it('入れ替えて目的地にしても、要約の最後に入口を出す', () => {
    const { graph, names, route } = setup();
    const result = route(room('5101'), here('5-1-en'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const directions = describeRoute(graph, result.path, room('5101'), here('5-1-en'), names);
    expect(directions.summary).toBe('5号館1階 5101 → 5号館 南口');
    expect(directions.steps.at(-1)?.text).toMatch(/南口に着く/);
  });

  it('入口が目的地の建物の入口そのものなら「同じ」', () => {
    const { route } = setup();
    expect(route(here('8-1-en'), { kind: 'building', building: '8' })).toEqual({
      ok: false,
      reason: 'same',
    });
  });

  it('入口でないノードや、ないノードは経路網にない扱い', () => {
    const { route } = setup();
    expect(route(here('5-3-c1'), room('8101'))).toMatchObject({ ok: false, reason: 'no-data' });
    expect(route(here('nothing'), room('8101'))).toMatchObject({
      ok: false,
      reason: 'no-data',
      which: ['from'],
    });
  });
});

describe('endpoint', () => {
  it('URL の文字列と相互に変換できる', () => {
    for (const e of [
      room('5301'),
      room('8-2-lecturers'),
      { kind: 'building', building: '1' },
      { kind: 'here', node: '5-1-en' },
    ] as Endpoint[]) {
      expect(parseEndpoint(formatEndpoint(e))).toEqual(e);
    }
    expect(formatEndpoint({ kind: 'here', node: '5-1-en' })).toBe('here:5-1-en');
    expect(parseEndpoint('')).toBeUndefined();
    expect(parseEndpoint('b:')).toBeUndefined();
    expect(parseEndpoint('here:')).toBeUndefined();
    expect(parseEndpoint(null)).toBeUndefined();
  });

  it('所要時間は 1 分以上', () => {
    expect(estimateMinutes(0)).toBe(1);
    expect(estimateMinutes(140)).toBe(2);
  });
});

describe('図のない階をはさむ縦の接続', () => {
  it('図のない建物の入口から、図のある上の階へ階段で上がる', () => {
    const { route, graph, names } = setup(undefined, true);
    const result = route(room('8101'), room('1301'));
    if (!result.ok) throw new Error('経路が出ない');
    const d = describeRoute(graph, result.path, room('8101'), room('1301'), names);
    expect(d.summary).toBe('8号館1階 8101 → 北口 → 屋外 → 1号館 入口 → 東階段で3階へ → 1301');
    expect(d.steps.map((s) => [s.title, s.text])).toContainEqual(['1号館', '東階段で 3階へ上る']);
    expect(d.steps[d.steps.length - 1].title).toBe('1号館 3階');
    expect(d.steps[d.steps.length - 1].text).toContain('1301 に着く');
    // 入口(最も下の階とみなす)から図のある 2階まで 1 階分
    const arc = result.path.arcs.find((a) => a.edge.from === '1-en')!;
    expect(arc.cost).toBe(20);
  });

  it('エレベーターモードでは EV で上がり、下りるときは 1階へ', () => {
    const { route, graph, names } = setup(undefined, true);
    const result = route(room('1301'), room('8101'), 'elevator');
    if (!result.ok) throw new Error('経路が出ない');
    const d = describeRoute(graph, result.path, room('1301'), room('8101'), names);
    expect(d.steps.map((s) => [s.title, s.text])).toContainEqual([
      '1号館',
      'エレベーターで 1階へ下りる',
    ]);
    expect(d.steps.find((s) => s.title === '屋外')?.text).toContain('1号館 入口から外に出て');
    expect(d.summary).toBe('1号館3階 1301 → エレベーターで1階へ → 入口 → 屋外 → 8号館 北口 → 8101');
  });

  it('EV のある建物では、その階のあいだを EV で行けるなら行けない理由に挙げない', () => {
    const { route, graph, names } = setup((g) => {
      // 1号館だけエレベーターをなくす
      g.nodes = g.nodes.filter((n) => !(n.building === '1' && n.kind === 'elevator'));
      g.edges = g.edges.filter((e) => !e.from.startsWith('1-') || e.kind !== 'elevator');
      g.edges = g.edges.filter((e) => e.from !== '1-2-ev' && e.to !== '1-2-ev');
      g.edges = g.edges.filter((e) => e.from !== '1-3-ev' && e.to !== '1-3-ev');
    }, true);
    const result = route(room('5301'), room('1301'), 'elevator');
    expect(result).toMatchObject({ ok: false, reason: 'elevator' });
    if (result.ok || result.reason !== 'elevator') return;
    // 階段モードの経路は 5号館でも階段を使うが、5号館は EV で同じ階のあいだを行ける
    expect(result.stairsPath.arcs.some((a) => a.edge.from === '5-3-s')).toBe(true);
    expect(explainElevatorFailure(graph, result.stairsPath, names)).toEqual([
      expect.stringContaining('1号館にはエレベーターの情報がありません'),
    ]);
  });
});
