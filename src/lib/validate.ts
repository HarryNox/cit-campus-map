// 地図データの検証。scripts/validate-data.ts から CI で実行する。
// Node から直接読み込むため、このファイルからの import は拡張子 .ts 付きで書く
import { boundingBox, isSelfIntersecting, pointInPolygon, signedArea } from './geometry.ts';
import { normalizeText } from './normalize.ts';
import type {
  BuildingDetail,
  Campus,
  FloorShapeKind,
  Point,
  RoomKind,
  RouteGraphData,
} from './types.ts';
import { validateGraph } from './validate-graph.ts';

export interface Issue {
  level: 'error' | 'warning';
  /** 問題のある場所(例: "buildings/5.json floors[2] rooms[0]") */
  where: string;
  message: string;
}

export interface ValidationInput {
  campus: Campus;
  /** ファイル名(拡張子なし)ごとの建物データ */
  buildings: Record<string, BuildingDetail>;
  /** 経路網(data/graph.json)。省略すると経路網は調べない */
  graph?: RouteGraphData;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SHAPE_KINDS: ReadonlySet<string> = new Set<FloorShapeKind>([
  'outline',
  'corridor',
  'stairs',
  'elevator',
  'toilet',
  'void',
  'outdoor',
  'other',
]);
const ROOM_KINDS: ReadonlySet<string> = new Set<RoomKind>(['room', 'toilet', 'common']);

/** 多角形の不正を調べ、見つかった問題を返す */
export function polygonProblems(
  polygon: unknown,
  bounds?: { width: number; height: number },
): string[] {
  if (!Array.isArray(polygon)) return ['多角形が配列ではありません'];
  if (polygon.length < 3) return [`頂点が ${polygon.length} 個しかありません(3 個以上必要)`];
  const invalid = polygon.findIndex(
    (p) =>
      !Array.isArray(p) || p.length !== 2 || !p.every((v) => typeof v === 'number' && isFinite(v)),
  );
  if (invalid >= 0) return [`頂点 ${invalid} が [x, y] の数値ではありません`];
  const points = polygon as Point[];
  const problems: string[] = [];
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    if (x1 === x2 && y1 === y2) problems.push(`頂点 ${i} と次の頂点が同じ位置です`);
  }
  if (Math.abs(signedArea(points)) < 1e-6) problems.push('面積が 0 です');
  if (problems.length === 0 && isSelfIntersecting(points)) problems.push('辺が交差しています');
  if (bounds) {
    const box = boundingBox(points);
    const outside =
      box.x < 0 ||
      box.y < 0 ||
      box.x + box.width > bounds.width ||
      box.y + box.height > bounds.height;
    if (outside) problems.push('図の範囲(width・height)からはみ出しています');
  }
  return problems;
}

export function validateData({ campus, buildings, graph }: ValidationInput): Issue[] {
  const issues: Issue[] = [];
  const error = (where: string, message: string) => issues.push({ level: 'error', where, message });
  const warn = (where: string, message: string) =>
    issues.push({ level: 'warning', where, message });

  // campus.json
  if (!DATE.test(campus.lastVerified ?? '')) {
    error('campus.json', 'lastVerified が YYYY-MM-DD の形式ではありません');
  }
  const sourceIds = new Set<string>();
  for (const source of campus.sources ?? []) {
    if (sourceIds.has(source.id))
      error('campus.json sources', `出典 ID "${source.id}" が重複しています`);
    sourceIds.add(source.id);
  }
  for (const id of campus.map?.sources ?? []) {
    if (!sourceIds.has(id))
      error('campus.json map.sources', `出典 "${id}" が sources にありません`);
  }
  const buildingIds = new Map<string, Campus['buildings'][number]>();
  campus.buildings.forEach((building, i) => {
    const where = `campus.json buildings[${i}](${building.id})`;
    if (buildingIds.has(building.id)) error(where, `建物 ID "${building.id}" が重複しています`);
    buildingIds.set(building.id, building);
    for (const problem of polygonProblems(building.polygon)) error(where, problem);
    for (const hole of building.holes ?? []) {
      for (const problem of polygonProblems(hole)) error(`${where} holes`, problem);
    }
    if (!pointInPolygon(building.label, building.polygon)) {
      warn(where, '名前の位置(label)が建物の外にあります');
    }
    const floorIds = new Set<string>();
    for (const floor of building.floors) {
      if (floorIds.has(floor.id)) error(where, `階 ID "${floor.id}" が重複しています`);
      floorIds.add(floor.id);
    }
  });

  // buildings/<id>.json
  const roomIds = new Map<string, string>();
  const roomNumbers = new Map<string, string>();
  for (const [file, detail] of Object.entries(buildings)) {
    const fileWhere = `buildings/${file}.json`;
    if (detail.building !== file) {
      error(fileWhere, `building "${detail.building}" がファイル名と一致しません`);
    }
    const building = buildingIds.get(detail.building);
    if (!building) {
      error(fileWhere, `建物 "${detail.building}" が campus.json にありません`);
      continue;
    }
    if (!DATE.test(detail.lastVerified ?? '')) {
      error(fileWhere, 'lastVerified が YYYY-MM-DD の形式ではありません');
    }
    for (const id of detail.sources ?? []) {
      if (!sourceIds.has(id))
        error(fileWhere, `出典 "${id}" が campus.json の sources にありません`);
    }
    const floorIds = new Set<string>();
    detail.floors.forEach((floor, fi) => {
      const floorWhere = `${fileWhere} floors[${fi}](${floor.id}階)`;
      if (floorIds.has(floor.id)) error(floorWhere, `階 "${floor.id}" が重複しています`);
      floorIds.add(floor.id);
      if (!building.floors.some((f) => f.id === floor.id)) {
        error(
          floorWhere,
          `階 "${floor.id}" が campus.json の ${building.name} の階構成にありません`,
        );
      }
      if (floor.metersPerPixel !== undefined && !(floor.metersPerPixel > 0)) {
        error(floorWhere, 'metersPerPixel は正の数にしてください');
      }
      const sizeOk = floor.width > 0 && floor.height > 0;
      if (!sizeOk) error(floorWhere, '図の大きさ(width・height)が正の数ではありません');
      const bounds = sizeOk ? { width: floor.width, height: floor.height } : undefined;
      issues.push(...shapeIssues(floor, floorWhere, bounds));
      floor.rooms.forEach((room, ri) => {
        const where = `${floorWhere} rooms[${ri}](${room.number ?? room.name ?? room.id})`;
        if (!room.id) {
          error(where, 'id がありません');
        } else if (roomIds.has(room.id)) {
          error(where, `部屋 ID "${room.id}" が ${roomIds.get(room.id)} と重複しています`);
        } else {
          roomIds.set(room.id, where);
        }
        if (!room.number && !room.name) error(where, '部屋番号と室名のどちらもありません');
        if (room.number) {
          const key = normalizeText(room.number);
          if (roomNumbers.has(key)) {
            error(where, `部屋番号 "${room.number}" が ${roomNumbers.get(key)} と重複しています`);
          } else {
            roomNumbers.set(key, where);
          }
          if (room.id !== room.number)
            warn(where, '番号のある部屋は id を番号と同じにしてください');
          // 規則は「号館(1桁) + 階 + 2桁」。2桁の号館は規則が確認できていないため調べない
          if (building.number !== undefined && building.number < 10 && /^\d{4}$/.test(key)) {
            const expected = `${building.number}${floor.id}`;
            if (!key.startsWith(expected)) {
              warn(where, `部屋番号が「号館+階」(${expected}..)の規則に合いません`);
            }
          }
        }
        if (room.kind !== undefined && !ROOM_KINDS.has(room.kind)) {
          error(where, `kind "${room.kind}" は使えません(room・toilet・common)`);
        }
        if (room.mapLabel !== undefined && typeof room.mapLabel !== 'string') {
          error(where, 'mapLabel は文字列にしてください');
        }
        if (room.kind !== 'toilet' && /トイレ/.test(room.name ?? '')) {
          warn(where, 'トイレの部屋は kind を "toilet" にしてください(図で WC の色になります)');
        }
        for (const problem of polygonProblems(room.polygon, bounds)) error(where, problem);
        if (room.point && !pointInPolygon(room.point, room.polygon)) {
          warn(where, '代表点(point)が部屋の外にあります');
        }
      });
    });
  }
  if (graph) issues.push(...validateGraph(graph, campus, buildings));
  return issues;
}

/** 階の図形(shapes)の検証 */
function shapeIssues(
  floor: BuildingDetail['floors'][number],
  where: string,
  bounds: { width: number; height: number } | undefined,
): Issue[] {
  const issues: Issue[] = [];
  const { shapes } = floor;
  if (shapes === undefined || (Array.isArray(shapes) && shapes.length === 0)) {
    issues.push({
      level: 'warning',
      where,
      message: '図形(shapes)がありません。部屋だけを描きます',
    });
    return issues;
  }
  if (!Array.isArray(shapes)) {
    return [{ level: 'error', where, message: 'shapes は配列にしてください' }];
  }
  shapes.forEach((shape, i) => {
    const shapeWhere = `${where} shapes[${i}](${shape.kind}${shape.label ? ` ${shape.label}` : ''})`;
    if (!SHAPE_KINDS.has(shape.kind)) {
      issues.push({
        level: 'error',
        where: shapeWhere,
        message: `kind "${shape.kind}" は使えません`,
      });
    }
    if (shape.label !== undefined && typeof shape.label !== 'string') {
      issues.push({ level: 'error', where: shapeWhere, message: 'label は文字列にしてください' });
    }
    for (const problem of polygonProblems(shape.polygon, bounds)) {
      issues.push({ level: 'error', where: shapeWhere, message: problem });
    }
  });
  if (!shapes.some((s) => s.kind === 'outline')) {
    issues.push({
      level: 'error',
      where,
      message: '建物の外形(kind "outline")の図形がありません',
    });
  }
  return issues;
}
