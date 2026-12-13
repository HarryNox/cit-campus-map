// データ作成ツールの状態操作。画面(Editor.svelte)から切り離してテストする。
// P2 で経路網(ノード・エッジ)を置けるようにするときは、EditorTool に種類を足し、
// 同じように「下書き → 確定 → 階のデータへ反映」の関数をこのファイルに追加する。
import type { BuildingDetail, Floor, FloorImage, Point, Room } from '../lib/types.ts';

/** 配置する対象。現在は部屋だけ。P2 で 'node' | 'edge' を追加する */
export type EditorTool = 'room';

/** 部屋の属性の入力欄 */
export interface RoomFields {
  number: string;
  name: string;
  /** 読点・カンマ区切り */
  aliases: string;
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
  return {
    id,
    ...(number ? { number } : {}),
    ...(name ? { name } : {}),
    ...(aliases.length > 0 ? { aliases } : {}),
    polygon: polygon.map(snapPoint),
  };
}

export function roomFields(room: Room): RoomFields {
  return {
    number: room.number ?? '',
    name: room.name ?? '',
    aliases: (room.aliases ?? []).join(', '),
  };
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

export function emptyFloor(floorId: string, image: FloorImage): Floor {
  return { id: floorId, image, rooms: [] };
}
