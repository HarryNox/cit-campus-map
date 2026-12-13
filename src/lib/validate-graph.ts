// 経路網(data/graph.json)の検証。validate.ts の validateData から呼ぶ。
// Node から直接読み込むため、このファイルからの import は拡張子 .ts 付きで書く
import type { BuildingDetail, Campus, GraphEdge, GraphNode, RouteGraphData } from './types.ts';
import { distanceToPolygon } from './geometry.ts';
import type { Issue } from './validate.ts';

const NODE_KINDS = new Set(['corridor', 'door', 'stairs', 'elevator', 'entrance', 'outdoor']);
const EDGE_KINDS = new Set(['walk', 'stairs', 'elevator', 'outdoor']);
/** 扉のノードが部屋の輪郭からこれ以上(画素)離れていたら警告する */
const DOOR_TOLERANCE = 40;
/** 階段・エレベーターのノードが、同じ種類の図形からこれ以上(画素)離れていたらエラーにする */
const SHAFT_SHAPE_TOLERANCE = 40;

function isPoint(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((v) => typeof v === 'number' && isFinite(v))
  );
}

function nodeLabel(node: GraphNode): string {
  return node.name ? `${node.id}(${node.name})` : node.id;
}

export function validateGraph(
  graph: RouteGraphData,
  campus: Campus,
  buildings: Record<string, BuildingDetail>,
): Issue[] {
  const issues: Issue[] = [];
  const error = (where: string, message: string) => issues.push({ level: 'error', where, message });
  const warn = (where: string, message: string) =>
    issues.push({ level: 'warning', where, message });

  if (!Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    error('graph.json', 'nodes と edges の配列が必要です');
    return issues;
  }

  const campusBuildings = new Map(campus.buildings.map((b) => [b.id, b]));
  const details = new Map(Object.values(buildings).map((d) => [d.building, d]));
  const findFloor = (building: string, floor: string) =>
    details.get(building)?.floors.find((f) => f.id === floor);
  const floorIndex = (building: string, floor: string) =>
    campusBuildings.get(building)?.floors.findIndex((f) => f.id === floor) ?? -1;

  // ノード
  const nodes = new Map<string, GraphNode>();
  graph.nodes.forEach((node, i) => {
    const where = `graph.json nodes[${i}](${node.id ?? '?'})`;
    if (!node.id) {
      error(where, 'id がありません');
      return;
    }
    if (nodes.has(node.id)) {
      error(where, `ノード ID "${node.id}" が重複しています`);
      return;
    }
    nodes.set(node.id, node);
    if (!NODE_KINDS.has(node.kind)) error(where, `kind "${node.kind}" は使えません`);
    if (!isPoint([node.x, node.y])) error(where, 'x, y が数値ではありません');

    if (node.kind === 'outdoor') {
      if (node.building !== undefined || node.floor !== undefined) {
        error(where, '屋外のノードには building と floor を書きません');
      }
    } else if (!node.building) {
      error(where, `${node.kind} のノードには building が必要です`);
    }
    if (node.building !== undefined && !campusBuildings.has(node.building)) {
      error(where, `建物 "${node.building}" が campus.json にありません`);
      return;
    }

    if (node.floor !== undefined && node.building !== undefined) {
      const building = campusBuildings.get(node.building)!;
      if (!building.floors.some((f) => f.id === node.floor)) {
        error(where, `階 "${node.floor}" が ${building.name} の階構成にありません`);
      } else {
        const floor = findFloor(node.building, node.floor);
        if (!floor) {
          error(
            where,
            `${building.name} ${node.floor}階の図(buildings/${node.building}.json)がありません`,
          );
        } else {
          const { width, height } = floor;
          if (node.x < 0 || node.y < 0 || node.x > width || node.y > height) {
            error(where, '図の範囲の外にあります');
          }
          // 図形のある階では、案内に出る階段・エレベーターが図にも描かれていること
          if (
            (node.kind === 'stairs' || node.kind === 'elevator') &&
            (floor.shapes?.length ?? 0) > 0 &&
            !floor.shapes!.some(
              (s) =>
                s.kind === node.kind &&
                Array.isArray(s.polygon) &&
                s.polygon.length >= 3 &&
                distanceToPolygon([node.x, node.y], s.polygon) <= SHAFT_SHAPE_TOLERANCE,
            )
          ) {
            error(
              where,
              `${node.kind === 'stairs' ? '階段' : 'エレベーター'}の図形(shapes の kind "${node.kind}")がこのノードの位置にありません`,
            );
          }
          if (!floor.metersPerPixel) {
            // 階ごとに 1 回だけ出す
            const key = `${node.building}/${node.floor}`;
            if (!issues.some((x) => x.where === `buildings/${node.building}.json ${key}`)) {
              error(
                `buildings/${node.building}.json ${key}`,
                '経路網のある階には metersPerPixel(縮尺)が必要です',
              );
            }
          }
        }
      }
    }

    const needsFloor = node.kind !== 'outdoor' && node.kind !== 'entrance';
    if (needsFloor && node.floor === undefined) {
      error(where, `${node.kind} のノードには floor が必要です`);
    }
    if (node.kind === 'entrance' && node.floor !== undefined && !isPoint(node.campus)) {
      error(where, '階のある入口には全体図上の位置 campus: [x, y] が必要です');
    }
    if (node.kind !== 'entrance' && node.campus !== undefined) {
      warn(where, 'campus は入口のノードにだけ使います');
    }

    if (node.kind === 'door') {
      if (!node.room) {
        error(where, '扉のノードには room(部屋の ID)が必要です');
      } else if (node.building !== undefined && node.floor !== undefined) {
        const room = findFloor(node.building, node.floor)?.rooms.find((r) => r.id === node.room);
        if (!room) {
          error(
            where,
            `部屋 "${node.room}" が ${campusBuildings.get(node.building)?.name} ${node.floor}階にありません`,
          );
        } else if (distanceToPolygon([node.x, node.y], room.polygon) > DOOR_TOLERANCE) {
          warn(where, `部屋 "${node.room}" の輪郭から離れています`);
        }
      }
    } else if (node.room !== undefined) {
      error(where, 'room は扉のノードにだけ使います');
    }

    if (node.kind === 'stairs' || node.kind === 'elevator') {
      if (!node.shaft) error(where, `${node.kind} のノードには shaft(縦穴の ID)が必要です`);
    } else if (node.shaft !== undefined) {
      error(where, 'shaft は階段・エレベーターのノードにだけ使います');
    }
  });

  // エッジ
  const degree = new Map<string, number>();
  const pairs = new Set<string>();
  const shaftLinks = new Set<string>();
  /** 図のない階をはさむ縦の接続(図のない建物の入口と、図のある階の階段・EV)。縦穴の検証で使う */
  const groundLinks: { where: string; vertical: GraphNode }[] = [];
  graph.edges.forEach((edge: GraphEdge, i) => {
    const where = `graph.json edges[${i}](${edge.from} - ${edge.to})`;
    if (!EDGE_KINDS.has(edge.kind)) error(where, `kind "${edge.kind}" は使えません`);
    const a = nodes.get(edge.from);
    const b = nodes.get(edge.to);
    if (!a) error(where, `ノード "${edge.from}" がありません`);
    if (!b) error(where, `ノード "${edge.to}" がありません`);
    if (!a || !b) return;
    if (a.id === b.id) {
      error(where, '同じノードを結んでいます');
      return;
    }
    const pair = [a.id, b.id].sort().join('\u0000');
    if (pairs.has(pair)) error(where, '同じ 2 つのノードを結ぶエッジが重複しています');
    pairs.add(pair);
    degree.set(a.id, (degree.get(a.id) ?? 0) + 1);
    degree.set(b.id, (degree.get(b.id) ?? 0) + 1);
    if (edge.cost !== undefined && !(typeof edge.cost === 'number' && edge.cost > 0)) {
      error(where, 'cost は正の数にしてください');
    }

    if (edge.kind === 'walk') {
      if (
        a.floor === undefined ||
        a.building !== b.building ||
        a.floor !== b.floor ||
        a.kind === 'outdoor' ||
        b.kind === 'outdoor'
      ) {
        error(where, 'walk は同じ建物・同じ階のノードどうしを結びます');
      }
    } else if (edge.kind === 'outdoor') {
      const outside = (n: GraphNode) => n.kind === 'outdoor' || n.kind === 'entrance';
      if (!outside(a) || !outside(b)) {
        error(where, 'outdoor は屋外のノードか入口どうしを結びます');
      }
    } else if (edge.kind === 'stairs' || edge.kind === 'elevator') {
      const entrance = [a, b].find((n) => n.kind === 'entrance' && n.floor === undefined);
      const vertical = entrance === a ? b : a;
      if (entrance) {
        // 図のない階をはさむ縦の接続: 図のない階(1階など)の入口から、図のある上の階の階段・EV へ
        if (vertical.kind !== edge.kind || vertical.floor === undefined) {
          error(
            where,
            `${edge.kind} のエッジは ${edge.kind} のノードと、図のない建物の入口を結びます`,
          );
        } else if (vertical.building !== entrance.building) {
          error(where, '別の建物の入口と結んでいます');
        } else if (!edge.estimated || !edge.note) {
          error(where, '図のない階をはさむ縦の接続には estimated: true と note(根拠)が必要です');
        } else if (floorIndex(vertical.building!, vertical.floor) <= 0) {
          error(where, '入口と同じ階の階段・EV とは walk で結んでください');
        } else {
          groundLinks.push({ where, vertical });
        }
      } else if (a.kind !== edge.kind || b.kind !== edge.kind) {
        error(where, `${edge.kind} のエッジは ${edge.kind} のノードどうしを結びます`);
      } else if (a.shaft !== b.shaft || a.building !== b.building) {
        error(where, `別の縦穴(${a.shaft} と ${b.shaft})を結んでいます`);
      } else if (a.floor !== undefined && b.floor !== undefined && a.building !== undefined) {
        const gap = Math.abs(floorIndex(a.building, a.floor) - floorIndex(a.building, b.floor));
        if (gap !== 1) {
          error(where, `上下に隣り合う階どうしを結んでください(${a.floor}階と ${b.floor}階)`);
        } else {
          shaftLinks.add(`${a.shaft}\u0000${[a.floor, b.floor].sort().join('\u0000')}`);
        }
      }
    }
  });

  // 孤立したノード
  for (const node of nodes.values()) {
    if (!degree.get(node.id))
      error(`graph.json ${nodeLabel(node)}`, 'どのエッジにもつながっていません');
  }

  // 縦穴の整合: 同じ縦穴のノードは同じ建物・種類で、階が重ならず、隣り合う階どうしが結ばれている
  const shafts = new Map<string, GraphNode[]>();
  for (const node of nodes.values()) {
    if ((node.kind === 'stairs' || node.kind === 'elevator') && node.shaft) {
      shafts.set(node.shaft, [...(shafts.get(node.shaft) ?? []), node]);
    }
  }
  for (const [shaft, members] of shafts) {
    const where = `graph.json 縦穴 "${shaft}"`;
    const kinds = new Set(members.map((n) => n.kind));
    const owners = new Set(members.map((n) => n.building));
    if (kinds.size > 1 || owners.size > 1) {
      error(where, '階段とエレベーター、または別の建物のノードが混ざっています');
      continue;
    }
    const building = members[0].building!;
    const byIndex = new Map<number, GraphNode>();
    for (const node of members) {
      const index = floorIndex(building, node.floor ?? '');
      if (byIndex.has(index)) error(where, `${node.floor}階に 2 つ以上のノードがあります`);
      byIndex.set(index, node);
    }
    if (members.length < 2) {
      error(where, '1 つの階にしかありません(上下の階のノードと結んでください)');
      continue;
    }
    const sorted = [...byIndex.keys()].sort((x, y) => x - y);
    for (let k = 0; k + 1 < sorted.length; k++) {
      const lower = byIndex.get(sorted[k])!;
      const upper = byIndex.get(sorted[k + 1])!;
      if (sorted[k + 1] - sorted[k] !== 1) {
        error(where, `${lower.floor}階と ${upper.floor}階のあいだの階にノードがありません`);
      } else if (
        !shaftLinks.has(`${shaft}\u0000${[lower.floor, upper.floor].sort().join('\u0000')}`)
      ) {
        error(where, `${lower.floor}階と ${upper.floor}階が結ばれていません`);
      }
    }
  }

  // 図のない階をはさむ縦の接続は、縦穴の最も下の階のノードから出す(途中の階から入口へ飛ばない)
  for (const { where, vertical } of groundLinks) {
    const members = shafts.get(vertical.shaft ?? '') ?? [];
    const index = floorIndex(vertical.building!, vertical.floor!);
    if (members.some((n) => floorIndex(n.building!, n.floor ?? '') < index)) {
      error(where, `縦穴 "${vertical.shaft}" の最も下の階のノードと結んでください`);
    }
  }

  // つながり: 経路網全体が 1 つにつながっていること(通行不可のエッジも含めて数える)
  const adjacency = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to)) continue;
    adjacency.set(edge.from, [...(adjacency.get(edge.from) ?? []), edge.to]);
    adjacency.set(edge.to, [...(adjacency.get(edge.to) ?? []), edge.from]);
  }
  const component = new Map<string, number>();
  const sizes: number[] = [];
  for (const id of nodes.keys()) {
    if (component.has(id) || !degree.get(id)) continue;
    const index = sizes.length;
    let size = 0;
    const stack = [id];
    component.set(id, index);
    while (stack.length > 0) {
      const current = stack.pop()!;
      size++;
      for (const next of adjacency.get(current) ?? []) {
        if (!component.has(next)) {
          component.set(next, index);
          stack.push(next);
        }
      }
    }
    sizes.push(size);
  }
  const main = sizes.indexOf(Math.max(...sizes));
  sizes.forEach((size, index) => {
    if (index === main) return;
    const sample = [...component.entries()]
      .filter(([, c]) => c === index)
      .slice(0, 3)
      .map(([id]) => id);
    error(
      'graph.json',
      `ほかとつながっていないノードのまとまりがあります(${size} 個: ${sample.join(', ')}${size > 3 ? ' …' : ''})`,
    );
  });

  // 部屋: すべての部屋に扉があり、その扉が経路網の本体につながっていること
  const doorsByRoom = new Map<string, GraphNode[]>();
  for (const node of nodes.values()) {
    if (node.kind === 'door' && node.room) {
      doorsByRoom.set(node.room, [...(doorsByRoom.get(node.room) ?? []), node]);
    }
  }
  for (const detail of Object.values(buildings)) {
    for (const floor of detail.floors) {
      for (const room of floor.rooms) {
        const where = `graph.json 部屋 ${room.number ?? room.name ?? room.id}(${campusBuildings.get(detail.building)?.name ?? detail.building} ${floor.id}階)`;
        const doors = doorsByRoom.get(room.id) ?? [];
        if (doors.length === 0) {
          error(where, '部屋が経路網につながっていません(扉のノードがありません)');
        } else if (!doors.some((d) => component.get(d.id) === main)) {
          error(where, '部屋の扉が経路網の本体につながっていません');
        }
      }
    }
  }

  // 建物: 部屋のデータがある建物には入口が必要
  for (const detail of Object.values(buildings)) {
    const hasRooms = detail.floors.some((f) => f.rooms.length > 0);
    const hasEntrance = [...nodes.values()].some(
      (n) => n.kind === 'entrance' && n.building === detail.building,
    );
    if (hasRooms && !hasEntrance) {
      error(`graph.json 建物 ${detail.building}`, '部屋のある建物に入口のノードがありません');
    }
  }

  return issues;
}
