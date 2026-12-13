// データ作成ツールの状態操作。画面(Editor.svelte)から切り離してテストする。
import { distanceToPolygon, pointInPolygon } from '../lib/geometry.ts';
import type {
  BuildingDetail,
  Floor,
  FloorShape,
  FloorShapeKind,
  GraphEdge,
  GraphEdgeKind,
  GraphNode,
  GraphNodeKind,
  Point,
  Room,
  RoomKind,
  RouteGraphData,
} from '../lib/types.ts';

/** 配置する対象。部屋の多角形、図形(外形・廊下・階段など)、経路網のノード、経路網のエッジ */
export type EditorTool = 'room' | 'shape' | 'node' | 'edge';

/** 部屋の属性の入力欄 */
export interface RoomFields {
  number: string;
  name: string;
  /** 読点・カンマ区切り */
  aliases: string;
  kind: RoomKind;
  /** 図に出す短い名前。改行は "\n" と書く */
  mapLabel: string;
}

/** 図形の属性の入力欄 */
export interface ShapeFields {
  kind: FloorShapeKind;
  /** 空なら種類ごとの既定の文字。改行は "\n" と書く */
  label: string;
  /** 文字を出さない(label を "" にする) */
  noLabel: boolean;
}

/** 入力欄の "\n" を改行に */
function unescapeNewlines(text: string): string {
  return text.replace(/\\n/g, '\n');
}

/** 改行を入力欄の "\n" に */
function escapeNewlines(text: string): string {
  return text.replace(/\n/g, '\\n');
}

/** 頂点を画素単位にそろえる */
export function snapPoint([x, y]: Point): Point {
  return [Math.round(x), Math.round(y)];
}

/** 下書きの多角形に頂点を足す。直前と同じ位置は無視する */
export function addVertex(draft: readonly Point[], point: Point): Point[] {
  const p = snapPoint(point);
  const last = draft[draft.length - 1];
  if (last && last[0] === p[0] && last[1] === p[1]) return [...draft];
  return [...draft, p];
}

/** 最初の頂点の近く(画面上の距離)をクリックしたら、多角形を閉じる合図とみなす */
export function isNearFirstVertex(
  draft: readonly Point[],
  point: Point,
  tolerance: number,
): boolean {
  if (draft.length < 3) return false;
  const [x, y] = draft[0];
  return Math.hypot(point[0] - x, point[1] - y) <= tolerance;
}

export function parseAliases(text: string): string[] {
  return text
    .split(/[,、，]/)
    .map((s) => s.trim())
    .filter((s) => s !== '');
}

/** 番号があれば番号、なければ「建物-階-連番」の ID を作る */
export function makeRoomId(
  buildingId: string,
  floorId: string,
  number: string,
  existingIds: ReadonlySet<string>,
): string {
  if (number.trim()) return number.trim();
  for (let i = 1; ; i++) {
    const id = `${buildingId}-${floorId}-room${i}`;
    if (!existingIds.has(id)) return id;
  }
}

/** 入力欄と多角形から部屋を作る。番号も室名もなければエラーの文言を返す */
export function buildRoom(
  fields: RoomFields,
  polygon: readonly Point[],
  id: string,
): Room | string {
  const number = fields.number.trim();
  const name = fields.name.trim();
  if (!number && !name) return '部屋番号か室名のどちらかを入力してください';
  if (polygon.length < 3) return '頂点を 3 つ以上置いてください';
  const aliases = parseAliases(fields.aliases);
  const mapLabel = unescapeNewlines(fields.mapLabel.trim());
  return {
    id,
    ...(number ? { number } : {}),
    ...(name ? { name } : {}),
    ...(aliases.length > 0 ? { aliases } : {}),
    ...(fields.kind !== 'room' ? { kind: fields.kind } : {}),
    ...(mapLabel ? { mapLabel } : {}),
    polygon: polygon.map(snapPoint),
  };
}

export function roomFields(room: Room): RoomFields {
  return {
    number: room.number ?? '',
    name: room.name ?? '',
    aliases: (room.aliases ?? []).join(', '),
    kind: room.kind ?? 'room',
    mapLabel: escapeNewlines(room.mapLabel ?? ''),
  };
}

/** 入力欄と多角形から図形を作る。頂点が足りなければエラーの文言を返す */
export function buildShape(fields: ShapeFields, polygon: readonly Point[]): FloorShape | string {
  if (polygon.length < 3) return '頂点を 3 つ以上置いてください';
  const label = unescapeNewlines(fields.label.trim());
  return {
    kind: fields.kind,
    polygon: polygon.map(snapPoint),
    ...(fields.noLabel ? { label: '' } : label ? { label } : {}),
  };
}

export function shapeFields(shape: FloorShape): ShapeFields {
  return {
    kind: shape.kind,
    label: escapeNewlines(shape.label ?? ''),
    noLabel: shape.label === '',
  };
}

/**
 * 図形を足す(index なし)か、index の図形を置き換える。
 * 図形は並び順に下から描くので、新しい外形は先頭に、ほかは末尾に足す
 */
export function upsertShape(
  shapes: readonly FloorShape[],
  shape: FloorShape,
  index?: number,
): FloorShape[] {
  if (index !== undefined && index >= 0 && index < shapes.length) {
    return shapes.map((s, i) => (i === index ? shape : s));
  }
  return shape.kind === 'outline' ? [shape, ...shapes] : [...shapes, shape];
}

export function removeShape(shapes: readonly FloorShape[], index: number): FloorShape[] {
  return shapes.filter((_, i) => i !== index);
}

/** 部屋を足す、または同じ ID の部屋を置き換える */
export function upsertRoom(rooms: readonly Room[], room: Room, replaceId?: string): Room[] {
  const target = replaceId ?? room.id;
  const index = rooms.findIndex((r) => r.id === target);
  if (index < 0) return [...rooms, room];
  return rooms.map((r, i) => (i === index ? room : r));
}

export function removeRoom(rooms: readonly Room[], id: string): Room[] {
  return rooms.filter((r) => r.id !== id);
}

/** 建物データの 1 つの階を差し替えた新しい建物データ(階は campus.json の順に並べる) */
export function withFloor(
  detail: BuildingDetail,
  floor: Floor,
  floorOrder: readonly string[],
): BuildingDetail {
  const floors = detail.floors.filter((f) => f.id !== floor.id);
  floors.push(floor);
  floors.sort((a, b) => floorOrder.indexOf(a.id) - floorOrder.indexOf(b.id));
  return { ...detail, floors };
}

/** 建物データがまだない建物の、空のデータ */
export function emptyBuildingDetail(buildingId: string, today: string): BuildingDetail {
  return {
    building: buildingId,
    lastVerified: today,
    verificationNote: '提供資料の間取り図との照合のみ。現地での確認はまだ行っていない',
    sources: ['cit-floor-plans'],
    floors: [],
  };
}

/** 図のない階に、大きさ(下敷き画像の画素数など)を決めて空の図を作る */
export function emptyFloor(floorId: string, size: { width: number; height: number }): Floor {
  return { id: floorId, width: size.width, height: size.height, shapes: [], rooms: [] };
}

// ---------- 経路網 ----------

/** ノードの ID の頭に付ける、種類ごとの短い印 */
const KIND_PREFIX: Record<GraphNodeKind, string> = {
  corridor: 'c',
  door: 'd',
  stairs: 's',
  elevator: 'ev',
  entrance: 'en',
  outdoor: 'o',
};

/**
 * 新しいノードの ID。階のノードは「建物-階-種類連番」、図のない建物の入口は「建物-en連番」、
 * 屋外は「o-連番」
 */
export function makeNodeId(
  kind: GraphNodeKind,
  place: { building?: string; floor?: string },
  existingIds: ReadonlySet<string>,
): string {
  const prefix =
    kind === 'outdoor'
      ? 'o-'
      : place.floor !== undefined
        ? `${place.building}-${place.floor}-${KIND_PREFIX[kind]}`
        : `${place.building}-${KIND_PREFIX[kind]}`;
  for (let i = 1; ; i++) {
    const id = `${prefix}${i}`;
    if (!existingIds.has(id)) return id;
  }
}

/** クリックした位置の部屋(中にあればその部屋、なければ最も近い部屋) */
export function nearestRoom(rooms: readonly Room[], point: Point): Room | undefined {
  let best: Room | undefined;
  let bestDistance = Infinity;
  for (const room of rooms) {
    if (pointInPolygon(point, room.polygon)) return room;
    const d = distanceToPolygon(point, room.polygon);
    if (d < bestDistance) {
      bestDistance = d;
      best = room;
    }
  }
  return best;
}

/** 2 つのノードを結ぶエッジの種類。結べない組み合わせなら理由の文を返す */
export function inferEdgeKind(a: GraphNode, b: GraphNode): GraphEdgeKind | string {
  if (a.id === b.id) return '同じノードは結べません';
  const vertical = (n: GraphNode) => n.kind === 'stairs' || n.kind === 'elevator';
  if (a.floor !== undefined && a.building === b.building && a.floor === b.floor) return 'walk';
  if (vertical(a) && vertical(b) && a.shaft === b.shaft && a.kind === b.kind) {
    return a.kind as 'stairs' | 'elevator';
  }
  const outside = (n: GraphNode) => n.kind === 'outdoor' || n.kind === 'entrance';
  if (outside(a) && outside(b)) return 'outdoor';
  return '同じ階のノードどうし、屋外と入口、または同じ縦穴の階段・エレベーターどうしを結んでください';
}

function samePair(edge: GraphEdge, a: string, b: string): boolean {
  return (edge.from === a && edge.to === b) || (edge.from === b && edge.to === a);
}

export function addNode(graph: RouteGraphData, node: GraphNode): RouteGraphData {
  return { ...graph, nodes: [...graph.nodes, node] };
}

/** ノードの属性を変える。値が undefined の属性は消す */
export function updateNode(
  graph: RouteGraphData,
  id: string,
  patch: Partial<Omit<GraphNode, 'id'>>,
): RouteGraphData {
  return {
    ...graph,
    nodes: graph.nodes.map((n) => {
      if (n.id !== id) return n;
      const next: Record<string, unknown> = { ...n, ...patch };
      for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
      return next as unknown as GraphNode;
    }),
  };
}

/** ノードと、そのノードにつながるエッジを消す */
export function removeNode(graph: RouteGraphData, id: string): RouteGraphData {
  return {
    nodes: graph.nodes.filter((n) => n.id !== id),
    edges: graph.edges.filter((e) => e.from !== id && e.to !== id),
  };
}

/** エッジを足す。結べないとき・すでにあるときは理由の文を返す */
export function addEdge(graph: RouteGraphData, from: string, to: string): RouteGraphData | string {
  const a = graph.nodes.find((n) => n.id === from);
  const b = graph.nodes.find((n) => n.id === to);
  if (!a || !b) return 'ノードが見つかりません';
  const kind = inferEdgeKind(a, b);
  if (kind !== 'walk' && kind !== 'outdoor' && kind !== 'stairs' && kind !== 'elevator') {
    return kind;
  }
  if (graph.edges.some((e) => samePair(e, from, to))) return 'すでに結ばれています';
  return { ...graph, edges: [...graph.edges, { from, to, kind }] };
}

export function updateEdge(
  graph: RouteGraphData,
  from: string,
  to: string,
  patch: Partial<Omit<GraphEdge, 'from' | 'to' | 'kind'>>,
): RouteGraphData {
  return {
    ...graph,
    edges: graph.edges.map((e) => {
      if (!samePair(e, from, to)) return e;
      const next: Record<string, unknown> = { ...e, ...patch };
      for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
      return next as unknown as GraphEdge;
    }),
  };
}

export function removeEdge(graph: RouteGraphData, from: string, to: string): RouteGraphData {
  return { ...graph, edges: graph.edges.filter((e) => !samePair(e, from, to)) };
}

/**
 * 縦穴(同じ shaft の階段・エレベーター)の、上下に隣り合う階のノードをエッジで結ぶ。
 * すでに結ばれている組は足さない。floorOrder は建物の階 ID(下の階から)
 */
export function connectShaft(
  graph: RouteGraphData,
  building: string,
  shaft: string,
  floorOrder: readonly string[],
): RouteGraphData {
  const members = graph.nodes
    .filter(
      (n) =>
        n.building === building &&
        n.shaft === shaft &&
        (n.kind === 'stairs' || n.kind === 'elevator') &&
        n.floor !== undefined,
    )
    .sort((a, b) => floorOrder.indexOf(a.floor!) - floorOrder.indexOf(b.floor!));
  const edges = [...graph.edges];
  for (let i = 0; i + 1 < members.length; i++) {
    const a = members[i];
    const b = members[i + 1];
    if (floorOrder.indexOf(b.floor!) - floorOrder.indexOf(a.floor!) !== 1) continue;
    if (a.kind !== b.kind) continue;
    if (edges.some((e) => samePair(e, a.id, b.id))) continue;
    edges.push({ from: a.id, to: b.id, kind: a.kind as 'stairs' | 'elevator' });
  }
  return { ...graph, edges };
}

/** 画面上の点に最も近いノード(tolerance 以内) */
export function hitNode(
  nodes: readonly { id: string; at: Point }[],
  point: Point,
  tolerance: number,
): string | undefined {
  let best: string | undefined;
  let bestDistance = tolerance;
  for (const { id, at } of nodes) {
    const d = Math.hypot(at[0] - point[0], at[1] - point[1]);
    if (d <= bestDistance) {
      bestDistance = d;
      best = id;
    }
  }
  return best;
}
