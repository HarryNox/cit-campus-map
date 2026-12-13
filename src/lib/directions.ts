// 最短経路を「階ごとの区間」と手順の文に変える
import type { Arc, Endpoint, PathResult, RouteGraph } from './graph.ts';
import type { BuildingDetail, Campus, GraphNode, RouteGraphData } from './types.ts';

/** 建物・階・部屋の表示名を引く */
export interface PlaceNames {
  building(id: string): string;
  hasBuilding(id: string): boolean;
  floor(building: string, floor: string): string;
  /** 下の階から数えた順番。分からなければ -1 */
  floorIndex(building: string, floor: string): number;
  /** 最も下の階の ID(図のない建物の入口がある階とみなす)。階構成がなければ "" */
  lowestFloor(building: string): string;
  room(id: string): { label: string; building: string; floor: string } | undefined;
  /** 入口ノードの表示名(例: "5号館 北西口")。入口でなければ undefined */
  entrance(nodeId: string): string | undefined;
}

export function placeNames(
  campus: Campus,
  details: Iterable<BuildingDetail>,
  graph: RouteGraphData = { nodes: [], edges: [] },
): PlaceNames {
  const buildings = new Map(campus.buildings.map((b) => [b.id, b]));
  const entrances = new Map(
    graph.nodes
      .filter((n) => n.kind === 'entrance')
      .map((n) => {
        const building = n.building ? (buildings.get(n.building)?.name ?? n.building) + ' ' : '';
        return [n.id, building + (n.name ?? '入口')] as const;
      }),
  );
  const rooms = new Map<string, { label: string; building: string; floor: string }>();
  for (const detail of details) {
    for (const floor of detail.floors) {
      for (const room of floor.rooms) {
        rooms.set(room.id, {
          label: room.number ?? room.name ?? room.id,
          building: detail.building,
          floor: floor.id,
        });
      }
    }
  }
  return {
    building: (id) => buildings.get(id)?.name ?? id,
    hasBuilding: (id) => buildings.has(id),
    floor: (b, f) => buildings.get(b)?.floors.find((x) => x.id === f)?.label ?? `${f}階`,
    floorIndex: (b, f) => buildings.get(b)?.floors.findIndex((x) => x.id === f) ?? -1,
    lowestFloor: (b) => buildings.get(b)?.floors[0]?.id ?? '',
    room: (id) => rooms.get(id),
    entrance: (id) => entrances.get(id),
  };
}

/** 出発地・目的地の表示。known は、その部屋・建物がデータにあるか */
export function describeEndpoint(
  endpoint: Endpoint,
  names: PlaceNames,
): { title: string; sub: string; known: boolean } {
  if (endpoint.kind === 'here') {
    const label = names.entrance(endpoint.node);
    return label
      ? { title: label, sub: '現在地に近い入口（推定）', known: true }
      : { title: '現在地付近', sub: '見つかりません', known: false };
  }
  if (endpoint.kind === 'building') {
    const known = names.hasBuilding(endpoint.building);
    return {
      title: known ? names.building(endpoint.building) : endpoint.building,
      sub: known ? '建物の入口まで' : '見つかりません',
      known,
    };
  }
  const info = names.room(endpoint.room);
  if (!info) return { title: endpoint.room, sub: '見つかりません', known: false };
  return {
    title: info.label,
    sub: `${names.building(info.building)} ${names.floor(info.building, info.floor)}`,
    known: true,
  };
}

/** 地図に描く区間。floor は階の図の座標、outdoor は全体図の座標で描く */
export type Leg =
  | { kind: 'floor'; building: string; floor: string; nodes: GraphNode[]; distance: number }
  | { kind: 'outdoor'; nodes: GraphNode[]; distance: number };

/** 区間のあいだの階の移動 */
export interface VerticalMove {
  kind: 'stairs' | 'elevator';
  building: string;
  name: string;
  /** 図のない建物の入口(floor なし)から・へ移るときは "" */
  fromFloor: string;
  toFloor: string;
  /** この移動のあとに歩く区間の番号 */
  nextLeg: number;
}

export interface RouteStep {
  /** 見出し(例: "5号館 3階"、"屋外") */
  title: string;
  text: string;
  /** 押したときに見せる区間の番号 */
  leg: number;
}

export interface Directions {
  legs: Leg[];
  moves: VerticalMove[];
  steps: RouteStep[];
  /** 「5号館3階 5301 → 東階段で1階へ → …」の形の要約 */
  summary: string;
  /** 歩く距離(メートル) */
  distance: number;
  cost: number;
}

function verticalName(node: GraphNode): string {
  return node.name ?? (node.kind === 'elevator' ? 'エレベーター' : '階段');
}

function entranceName(node: GraphNode): string {
  return node.name ?? '入口';
}

/** 経路を区間に分ける。階段・エレベーターで階を移るところと、入口で屋内外が変わるところで区切る */
export function splitLegs(
  graph: RouteGraph,
  path: PathResult,
): { legs: Leg[]; moves: VerticalMove[] } {
  const legs: Leg[] = [];
  const moves: VerticalMove[] = [];
  const node = (id: string) => graph.nodes.get(id)!;
  let current: Leg | undefined;
  let pending: VerticalMove | undefined;
  path.arcs.forEach((arc: Arc, i) => {
    const a = node(path.nodes[i]);
    const b = node(path.nodes[i + 1]);
    if (arc.edge.kind === 'stairs' || arc.edge.kind === 'elevator') {
      // 同じ縦穴で続けて移動したときは 1 回の移動にまとめる。
      // 図のない階をはさむ移動では片方が建物の入口(floor なし)なので、名前は階段・EV の側から取る
      const vertical = a.kind === arc.edge.kind ? a : b;
      if (pending) {
        pending.toFloor = b.floor ?? '';
      } else {
        pending = {
          kind: arc.edge.kind,
          building: vertical.building!,
          name: verticalName(vertical),
          fromFloor: a.floor ?? '',
          toFloor: b.floor ?? '',
          nextLeg: -1,
        };
      }
      current = undefined;
      return;
    }
    const isOutdoor = arc.edge.kind === 'outdoor';
    const sameLeg =
      current &&
      (isOutdoor
        ? current.kind === 'outdoor'
        : current.kind === 'floor' && current.building === a.building && current.floor === a.floor);
    if (!current || !sameLeg) {
      current = isOutdoor
        ? { kind: 'outdoor', nodes: [a], distance: 0 }
        : { kind: 'floor', building: a.building!, floor: a.floor!, nodes: [a], distance: 0 };
      legs.push(current);
      if (pending) {
        pending.nextLeg = legs.length - 1;
        moves.push(pending);
        pending = undefined;
      }
    }
    current.nodes.push(b);
    current.distance += arc.distance;
  });
  return { legs, moves };
}

function meters(distance: number): string {
  if (distance < 5) return '';
  return `（約 ${Math.round(distance / 5) * 5} m）`;
}

export function describeRoute(
  graph: RouteGraph,
  path: PathResult,
  from: Endpoint,
  to: Endpoint,
  names: PlaceNames,
): Directions {
  const { legs, moves } = splitLegs(graph, path);
  const steps: RouteStep[] = [];
  const chain: string[] = [];

  const roomLabel = (id: string) => names.room(id)?.label ?? id;
  const where = (building: string, floor: string, space = ' ') =>
    `${names.building(building)}${space}${names.floor(building, floor)}`;
  const entranceLabel = (n: GraphNode) =>
    `${n.building ? names.building(n.building) + ' ' : ''}${entranceName(n)}`;

  // 要約の最初
  if (from.kind === 'room') {
    const info = names.room(from.room);
    chain.push(
      info ? `${where(info.building, info.floor, '')} ${info.label}` : roomLabel(from.room),
    );
  } else if (from.kind === 'here') {
    chain.push(names.entrance(from.node) ?? '現在地付近');
  } else {
    chain.push(names.building(from.building));
  }

  legs.forEach((leg, i) => {
    const first = leg.nodes[0];
    const last = leg.nodes[leg.nodes.length - 1];
    const isLastLeg = i === legs.length - 1;
    const move = moves.find((m) => m.nextLeg === i);
    if (move) {
      // "" は図のない建物の入口の階(最も下の階とみなす)
      const fromFloor = move.fromFloor || names.lowestFloor(move.building);
      const toFloor = move.toFloor || names.lowestFloor(move.building);
      const up =
        names.floorIndex(move.building, toFloor) > names.floorIndex(move.building, fromFloor);
      const toLabel = names.floor(move.building, toFloor);
      steps.push({
        title: names.building(move.building),
        text: `${move.name}で ${toLabel}へ${up ? '上る' : '下りる'}`,
        leg: i,
      });
      chain.push(`${move.name}で${toLabel}へ`);
    }

    if (leg.kind === 'outdoor') {
      // 現在地から始まる経路は、入口の前(建物の外)から歩き始める
      const start =
        first.kind !== 'entrance'
          ? ''
          : i === 0 && from.kind === 'here'
            ? `${entranceLabel(first)}の前から、`
            : `${entranceLabel(first)}から外に出て、`;
      const goal = last.kind === 'entrance' ? `${entranceLabel(last)}へ` : '目的地へ';
      const noIndoor = isLastLeg && last.kind === 'entrance' && last.floor === undefined;
      steps.push({
        title: '屋外',
        text: `${start}${goal}${meters(leg.distance)}${noIndoor ? '。建物の中の経路データはまだありません' : ''}`,
        leg: i,
      });
      // 出た入口は、その前の階の区間で要約に入れている。
      // 図のない階の入口へ階段・EV で直接下りたときは階の区間がないので、ここで入れる
      if (move && first.kind === 'entrance') chain.push(entranceName(first));
      chain.push('屋外');
      if (last.kind === 'entrance') chain.push(entranceLabel(last));
      return;
    }

    // 階の中の区間
    let start: string;
    if (i === 0 && first.kind === 'door' && first.room) start = `${roomLabel(first.room)} を出て、`;
    else if (first.kind === 'entrance') start = `${entranceName(first)}から入り、`;
    else start = '';
    let goal: string;
    if (isLastLeg && last.kind === 'door' && last.room) goal = `${roomLabel(last.room)} に着く`;
    else if (isLastLeg && last.kind === 'entrance') goal = `${entranceName(last)}に着く`;
    else if (last.kind === 'entrance') goal = `${entranceName(last)}へ`;
    else if (last.kind === 'stairs' || last.kind === 'elevator') goal = `${verticalName(last)}へ`;
    else goal = '次へ';
    steps.push({
      title: where(leg.building, leg.floor),
      text: `${start}${goal}${meters(leg.distance)}`,
      leg: i,
    });
    if (!isLastLeg && last.kind === 'entrance') chain.push(entranceName(last));
  });

  // 要約の最後
  if (to.kind === 'room') {
    chain.push(roomLabel(to.room));
  } else if (to.kind === 'here') {
    // 入れ替えで「現在地に近い入口」が目的地になったとき。屋外の区間で着いていれば入れてある
    const label = names.entrance(to.node) ?? '現在地付近';
    if (chain[chain.length - 1] !== label) chain.push(label);
  } else if (legs.length === 0 || chain[chain.length - 1] === '屋外') {
    chain.push(names.building(to.building));
  }

  return {
    legs,
    moves,
    steps,
    summary: chain.join(' → '),
    distance: path.distance,
    cost: path.cost,
  };
}

/**
 * エレベーターモードで行けない理由。階段モードの経路のうち、階段や段差を使うところを挙げる
 */
export function explainElevatorFailure(
  graph: RouteGraph,
  stairsPath: PathResult,
  names: PlaceNames,
): string[] {
  const reasons: string[] = [];
  const seen = new Set<string>();
  // 縦穴ごとに、エレベーターで行き来できる階。図のない建物の入口(floor なし)は最も下の階とみなす
  const shafts = new Map<string, { building: string; floors: Set<string> }>();
  const addFloor = (node: GraphNode, floor: string) => {
    if (!node.shaft || !node.building) return;
    const entry = shafts.get(node.shaft) ?? { building: node.building, floors: new Set() };
    entry.floors.add(floor);
    shafts.set(node.shaft, entry);
  };
  for (const node of graph.nodes.values()) {
    if (node.kind === 'elevator' && node.floor) addFloor(node, node.floor);
  }
  for (const arcs of graph.adjacency.values()) {
    for (const arc of arcs) {
      if (arc.edge.kind !== 'elevator') continue;
      const a = graph.nodes.get(arc.edge.from);
      const b = graph.nodes.get(arc.edge.to);
      const elevator = a?.kind === 'elevator' ? a : b;
      const other = elevator === a ? b : a;
      if (elevator && other?.kind === 'entrance' && other.floor === undefined) {
        addFloor(elevator, names.lowestFloor(other.building ?? ''));
      }
    }
  }
  const elevatorBuildings = new Set([...shafts.values()].map((s) => s.building));
  const elevatorServes = (building: string, x: string, y: string) =>
    [...shafts.values()].some((s) => s.building === building && s.floors.has(x) && s.floors.has(y));
  stairsPath.arcs.forEach((arc, i) => {
    const a = graph.nodes.get(stairsPath.nodes[i])!;
    const b = graph.nodes.get(stairsPath.nodes[i + 1])!;
    const building = a.building ?? b.building;
    if (arc.edge.kind === 'stairs' && building) {
      const fromFloor = a.floor ?? names.lowestFloor(building);
      const toFloor = b.floor ?? names.lowestFloor(building);
      // その建物のエレベーターで同じ階のあいだを移動できるなら、行けない理由はほかの場所にある
      if (elevatorServes(building, fromFloor, toFloor)) return;
      const key = `stairs:${building}`;
      if (seen.has(key)) return;
      seen.add(key);
      const name = names.building(building);
      reasons.push(
        elevatorBuildings.has(building)
          ? `${name}のエレベーターでは、この経路で必要な階（${names.floor(building, fromFloor)}・${names.floor(building, toFloor)}）のあいだを移動できません。`
          : `${name}にはエレベーターの情報がありません（資料で確認できていません）。階の移動に階段が必要です。`,
      );
    } else if (arc.edge.steps) {
      const key = `steps:${a.id}:${b.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      const place = a.building ? names.building(a.building) : '屋外';
      reasons.push(
        `${place}に段差のある区間${arc.edge.note ? `（${arc.edge.note}）` : ''}があり、避ける経路がありません。`,
      );
    }
  });
  return reasons;
}
