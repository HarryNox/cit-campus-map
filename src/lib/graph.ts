// 経路網(data/graph.json)から探索用のグラフを作り、最短経路を求める。
// Node から直接読み込むため(検証スクリプト)、このファイルからの import は拡張子 .ts 付きで書く
import type {
  BuildingDetail,
  Campus,
  GraphEdge,
  GraphNode,
  Point,
  RouteGraphData,
} from './types.ts';

/** 経路の条件。階段モードは階段もエレベーターも使える。エレベーターモードは階段と段差を通らない */
export type RouteMode = 'stairs' | 'elevator';

/** 階段で 1 階分を移動するコスト(メートル相当)。上り下りの時間を平地の距離に置き換えた目安 */
export const STAIRS_COST_PER_FLOOR = 20;
/** エレベーターで 1 階分を移動するコスト。待ち時間を含めた目安で、階段より大きくする */
export const ELEVATOR_COST_PER_FLOOR = 30;
/** 階の縮尺がないときに使う値(メートル/画素) */
export const DEFAULT_METERS_PER_PIXEL = 0.07;
/** 所要時間の目安に使う歩く速さ(メートル/分) */
export const WALK_METERS_PER_MINUTE = 70;

export interface Arc {
  to: string;
  edge: GraphEdge;
  cost: number;
  /** 歩く距離(メートル)。階の移動は 0 */
  distance: number;
}

export interface RouteGraph {
  nodes: ReadonlyMap<string, GraphNode>;
  adjacency: ReadonlyMap<string, readonly Arc[]>;
  /** 部屋 ID → 扉ノードの ID */
  doorsByRoom: ReadonlyMap<string, readonly string[]>;
  /** 建物 ID → 入口ノードの ID */
  entrancesByBuilding: ReadonlyMap<string, readonly string[]>;
}

/** 全体図上の位置。屋外のノードと入口だけが持つ */
export function campusPosition(node: GraphNode): Point | undefined {
  if (node.floor === undefined) return [node.x, node.y];
  return node.campus;
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** 階の縮尺(メートル/画素)を引く関数を作る */
export function scaleLookup(
  details: Iterable<BuildingDetail>,
): (building: string, floor: string) => number {
  const scales = new Map<string, number>();
  for (const detail of details) {
    for (const floor of detail.floors) {
      if (floor.metersPerPixel) scales.set(`${detail.building}/${floor.id}`, floor.metersPerPixel);
    }
  }
  return (building, floor) => scales.get(`${building}/${floor}`) ?? DEFAULT_METERS_PER_PIXEL;
}

/** エッジの長さ(メートル)とコスト。データの誤りで求められないときは undefined */
export function measureEdge(
  edge: GraphEdge,
  a: GraphNode,
  b: GraphNode,
  scale: (building: string, floor: string) => number,
  floorIndex: (building: string, floor: string) => number,
): { cost: number; distance: number } | undefined {
  let length: number | undefined;
  let base: number | undefined;
  if (edge.kind === 'walk') {
    if (a.building === undefined || a.floor === undefined) return undefined;
    length = distance([a.x, a.y], [b.x, b.y]) * scale(a.building, a.floor);
    base = length;
  } else if (edge.kind === 'outdoor') {
    const pa = campusPosition(a);
    const pb = campusPosition(b);
    if (!pa || !pb) return undefined;
    length = distance(pa, pb);
    base = length;
  } else {
    // 片方が図のない建物の入口(floor なし)のときは、図のない階をはさむ縦の移動。入口は最も下の階にあるとみなす
    const upper = a.floor !== undefined ? a : b;
    const lower = upper === a ? b : a;
    if (upper.building === undefined || upper.floor === undefined) return undefined;
    if (lower.floor === undefined && lower.kind !== 'entrance') return undefined;
    const from = lower.floor === undefined ? 0 : floorIndex(upper.building, lower.floor);
    const floors = Math.abs(floorIndex(upper.building, upper.floor) - from);
    length = 0;
    base = floors * (edge.kind === 'stairs' ? STAIRS_COST_PER_FLOOR : ELEVATOR_COST_PER_FLOOR);
  }
  return { cost: edge.cost ?? base, distance: length };
}

export function buildRouteGraph(
  data: RouteGraphData,
  campus: Campus,
  details: Iterable<BuildingDetail>,
): RouteGraph {
  const nodes = new Map(data.nodes.map((n) => [n.id, n]));
  const scale = scaleLookup(details);
  const floorOrder = new Map(
    campus.buildings.map((b) => [b.id, b.floors.map((f) => f.id)] as const),
  );
  const floorIndex = (building: string, floor: string) =>
    floorOrder.get(building)?.indexOf(floor) ?? -1;
  const adjacency = new Map<string, Arc[]>();
  for (const id of nodes.keys()) adjacency.set(id, []);
  for (const edge of data.edges) {
    const a = nodes.get(edge.from);
    const b = nodes.get(edge.to);
    if (!a || !b) continue;
    const measured = measureEdge(edge, a, b, scale, floorIndex);
    if (!measured) continue;
    adjacency.get(a.id)!.push({ to: b.id, edge, ...measured });
    adjacency.get(b.id)!.push({ to: a.id, edge, ...measured });
  }
  const doorsByRoom = new Map<string, string[]>();
  const entrancesByBuilding = new Map<string, string[]>();
  for (const node of data.nodes) {
    if (node.kind === 'door' && node.room) {
      doorsByRoom.set(node.room, [...(doorsByRoom.get(node.room) ?? []), node.id]);
    }
    if (node.kind === 'entrance' && node.building) {
      entrancesByBuilding.set(node.building, [
        ...(entrancesByBuilding.get(node.building) ?? []),
        node.id,
      ]);
    }
  }
  return { nodes, adjacency, doorsByRoom, entrancesByBuilding };
}

/** そのモードで通れるエッジか */
export function edgeAllowed(edge: GraphEdge, mode: RouteMode): boolean {
  if (edge.closed) return false;
  if (mode === 'elevator') return edge.kind !== 'stairs' && !edge.steps;
  return true;
}

/** 最小ヒープ(Dijkstra の待ち行列) */
class MinHeap {
  private items: { id: string; cost: number }[] = [];

  get size(): number {
    return this.items.length;
  }

  push(id: string, cost: number) {
    const items = this.items;
    items.push({ id, cost });
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent].cost <= items[i].cost) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }

  pop(): { id: string; cost: number } | undefined {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length > 0 && last) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < items.length && items[l].cost < items[m].cost) m = l;
        if (r < items.length && items[r].cost < items[m].cost) m = r;
        if (m === i) break;
        [items[m], items[i]] = [items[i], items[m]];
        i = m;
      }
    }
    return top;
  }
}

export interface PathResult {
  /** 通るノードの ID(出発から順に) */
  nodes: string[];
  /** nodes[i] と nodes[i + 1] を結ぶエッジ */
  arcs: Arc[];
  cost: number;
  /** 歩く距離(メートル) */
  distance: number;
}

/**
 * 複数の出発点から、いずれかの目的点までの最短経路(Dijkstra 法)。
 * 出発点が複数あるのは、扉が 2 つある部屋や入口が複数ある建物のため
 */
export function shortestPath(
  graph: RouteGraph,
  sources: readonly string[],
  targets: ReadonlySet<string>,
  allow: (edge: GraphEdge) => boolean,
): PathResult | undefined {
  const best = new Map<string, number>();
  const previous = new Map<string, { from: string; arc: Arc }>();
  const heap = new MinHeap();
  for (const s of sources) {
    if (!graph.nodes.has(s)) continue;
    best.set(s, 0);
    heap.push(s, 0);
  }
  while (heap.size > 0) {
    const { id, cost } = heap.pop()!;
    if (cost > (best.get(id) ?? Infinity)) continue;
    if (targets.has(id)) {
      const nodes = [id];
      const arcs: Arc[] = [];
      let current = id;
      for (let step = previous.get(current); step; step = previous.get(current)) {
        nodes.unshift(step.from);
        arcs.unshift(step.arc);
        current = step.from;
      }
      return { nodes, arcs, cost, distance: arcs.reduce((sum, a) => sum + a.distance, 0) };
    }
    for (const arc of graph.adjacency.get(id) ?? []) {
      if (!allow(arc.edge)) continue;
      const next = cost + arc.cost;
      if (next < (best.get(arc.to) ?? Infinity)) {
        best.set(arc.to, next);
        previous.set(arc.to, { from: id, arc });
        heap.push(arc.to, next);
      }
    }
  }
  return undefined;
}

/**
 * 出発地・目的地。部屋か、建物(入口まで案内する)か、現在地に最も近い入口(here。node は入口ノードの ID)
 */
export type Endpoint =
  | { kind: 'room'; room: string }
  | { kind: 'building'; building: string }
  | { kind: 'here'; node: string };

const BUILDING_PREFIX = 'b:';
const HERE_PREFIX = 'here:';

/** URL に入れる文字列にする(部屋は ID、建物は "b:ID"、現在地に近い入口は "here:ノードID") */
export function formatEndpoint(endpoint: Endpoint): string {
  switch (endpoint.kind) {
    case 'room':
      return endpoint.room;
    case 'building':
      return BUILDING_PREFIX + endpoint.building;
    case 'here':
      return HERE_PREFIX + endpoint.node;
  }
}

export function parseEndpoint(text: string | null | undefined): Endpoint | undefined {
  const value = text?.trim();
  if (!value) return undefined;
  if (value.startsWith(BUILDING_PREFIX)) {
    const building = value.slice(BUILDING_PREFIX.length);
    return building ? { kind: 'building', building } : undefined;
  }
  if (value.startsWith(HERE_PREFIX)) {
    const node = value.slice(HERE_PREFIX.length);
    return node ? { kind: 'here', node } : undefined;
  }
  return { kind: 'room', room: value };
}

export function sameEndpoint(a: Endpoint, b: Endpoint): boolean {
  return formatEndpoint(a) === formatEndpoint(b);
}

/** 端点に対応するノード */
export function endpointNodes(graph: RouteGraph, endpoint: Endpoint): readonly string[] {
  switch (endpoint.kind) {
    case 'room':
      return graph.doorsByRoom.get(endpoint.room) ?? [];
    case 'building':
      return graph.entrancesByBuilding.get(endpoint.building) ?? [];
    case 'here':
      return graph.nodes.get(endpoint.node)?.kind === 'entrance' ? [endpoint.node] : [];
  }
}

export type RouteFailure =
  /** 出発地と目的地が同じ */
  | { reason: 'same' }
  /** 経路網につながっていない端点(データがない) */
  | { reason: 'no-data'; which: ('from' | 'to')[] }
  /**
   * エレベーターモードでは行けない(階段モードなら行ける)。
   * stairsPath は階段モードの経路で、どこで階段・段差が必要かの説明に使う
   */
  | { reason: 'elevator'; stairsPath: PathResult }
  /** 通行不可の区間などで、どのモードでも行けない */
  | { reason: 'unreachable' };

export type RouteOutcome = { ok: true; path: PathResult } | ({ ok: false } & RouteFailure);

export function findRoute(
  graph: RouteGraph,
  from: Endpoint,
  to: Endpoint,
  mode: RouteMode,
): RouteOutcome {
  if (sameEndpoint(from, to)) return { ok: false, reason: 'same' };
  const sources = endpointNodes(graph, from);
  const targets = endpointNodes(graph, to);
  const missing: ('from' | 'to')[] = [];
  if (sources.length === 0) missing.push('from');
  if (targets.length === 0) missing.push('to');
  if (missing.length > 0) return { ok: false, reason: 'no-data', which: missing };
  const targetSet = new Set(targets);
  // 現在地に近い入口が目的地の建物の入口だったときなど、出発点がそのまま目的点になる
  if (sources.some((s) => targetSet.has(s))) return { ok: false, reason: 'same' };
  const path = shortestPath(graph, sources, targetSet, (e) => edgeAllowed(e, mode));
  if (path) return { ok: true, path };
  if (mode === 'elevator') {
    const stairsPath = shortestPath(graph, sources, targetSet, (e) => edgeAllowed(e, 'stairs'));
    if (stairsPath) return { ok: false, reason: 'elevator', stairsPath };
  }
  return { ok: false, reason: 'unreachable' };
}

/** 所要時間の目安(分)。1 分未満は 1 分にする */
export function estimateMinutes(cost: number): number {
  return Math.max(1, Math.round(cost / WALK_METERS_PER_MINUTE));
}
