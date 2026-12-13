import { normalizeText } from './normalize.ts';
import type { BuildingDetail, Campus, CampusBuilding, Room } from './types.ts';

export interface RoomEntry {
  kind: 'room';
  room: Room;
  building: CampusBuilding;
  floorId: string;
  floorLabel: string;
  /** 正規化した番号 */
  numberKey?: string;
  /** 正規化した室名と別名 */
  nameKeys: string[];
}

export interface BuildingEntry {
  kind: 'building';
  building: CampusBuilding;
  nameKeys: string[];
}

export type SearchEntry = RoomEntry | BuildingEntry;

export interface SearchIndex {
  entries: SearchEntry[];
  /** フロア図のデータがある建物の ID */
  buildingsWithData: Set<string>;
}

export interface SearchResult {
  entry: SearchEntry;
  /** 小さいほど一致が強い */
  score: number;
}

/** 番号から推測した建物(データがまだない建物への案内に使う) */
export interface NumberHint {
  building: CampusBuilding;
  floorId?: string;
  hasData: boolean;
}

export interface SearchOutcome {
  normalized: string;
  results: SearchResult[];
  /** 部屋番号が完全に一致した部屋(1 件だけのとき) */
  exact?: RoomEntry;
  hint?: NumberHint;
}

export function buildSearchIndex(campus: Campus, details: readonly BuildingDetail[]): SearchIndex {
  const entries: SearchEntry[] = [];
  const buildingsWithData = new Set<string>();
  const byId = new Map(campus.buildings.map((b) => [b.id, b]));
  for (const detail of details) {
    const building = byId.get(detail.building);
    if (!building) continue;
    buildingsWithData.add(building.id);
    for (const floor of detail.floors) {
      const floorLabel = building.floors.find((f) => f.id === floor.id)?.label ?? `${floor.id}階`;
      for (const room of floor.rooms) {
        entries.push({
          kind: 'room',
          room,
          building,
          floorId: floor.id,
          floorLabel,
          numberKey: room.number ? normalizeText(room.number) : undefined,
          nameKeys: [room.name, ...(room.aliases ?? [])]
            .filter((s): s is string => !!s)
            .map(normalizeText),
        });
      }
    }
  }
  for (const building of campus.buildings) {
    if (building.outOfScope) continue;
    entries.push({
      kind: 'building',
      building,
      nameKeys: [building.name, building.description, ...(building.aliases ?? [])]
        .filter((s): s is string => !!s)
        .map(normalizeText),
    });
  }
  return { entries, buildingsWithData };
}

function scoreName(keys: readonly string[], q: string): number | undefined {
  let best: number | undefined;
  for (const key of keys) {
    const s = key === q ? 1 : key.startsWith(q) ? 2 : key.includes(q) ? 3 : undefined;
    if (s !== undefined && (best === undefined || s < best)) best = s;
  }
  return best;
}

function scoreEntry(entry: SearchEntry, q: string): number | undefined {
  const name = scoreName(entry.nameKeys, q);
  if (entry.kind === 'building') return name;
  const key = entry.numberKey;
  const num = !key
    ? undefined
    : key === q
      ? 0
      : key.startsWith(q)
        ? 1
        : key.includes(q)
          ? 2
          : undefined;
  if (num === undefined) return name;
  if (name === undefined) return num;
  return Math.min(num, name);
}

function sortKey(entry: SearchEntry): string {
  if (entry.kind === 'building') return entry.building.name;
  return entry.room.number ?? entry.room.name ?? entry.room.id;
}

/** 部屋番号の形の検索語から、建物と階を推測する(「号館 + 階 + 2桁」の規則による) */
function guessFromNumber(q: string, campus: Campus, index: SearchIndex): NumberHint | undefined {
  const m = /^(\d{1,2})(\d)(\d{2})$/.exec(q);
  if (!m) return undefined;
  const building = campus.buildings.find((b) => b.number === Number(m[1]) && !b.outOfScope);
  if (!building) return undefined;
  const floor = building.floors.find((f) => f.id === m[2]);
  return {
    building,
    floorId: floor?.id,
    hasData: index.buildingsWithData.has(building.id),
  };
}

export function search(
  query: string,
  index: SearchIndex,
  campus: Campus,
  limit = 30,
): SearchOutcome {
  const q = normalizeText(query);
  if (!q) return { normalized: q, results: [] };
  const results: SearchResult[] = [];
  for (const entry of index.entries) {
    const score = scoreEntry(entry, q);
    if (score !== undefined) results.push({ entry, score });
  }
  results.sort(
    (a, b) =>
      a.score - b.score ||
      // 同じ強さなら部屋を建物より先に
      (a.entry.kind === b.entry.kind ? 0 : a.entry.kind === 'room' ? -1 : 1) ||
      sortKey(a.entry).localeCompare(sortKey(b.entry), 'ja', { numeric: true }),
  );
  const exactRooms = results.filter(
    (r): r is SearchResult & { entry: RoomEntry } =>
      r.entry.kind === 'room' && r.entry.numberKey === q,
  );
  const hasRoom = results.some((r) => r.entry.kind === 'room');
  return {
    normalized: q,
    results: results.slice(0, limit),
    exact: exactRooms.length === 1 ? exactRooms[0].entry : undefined,
    hint: hasRoom ? undefined : guessFromNumber(q, campus, index),
  };
}
