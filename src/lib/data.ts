// data/ の JSON を読み込む。データは小さく、検索で全部屋を使うため、すべてビルドに含める
import { buildSearchIndex } from './search.ts';
import type { BuildingDetail, Campus, CampusBuilding, Floor, Source } from './types.ts';

const campusModules = import.meta.glob<Campus>('../../data/campus.json', {
  eager: true,
  import: 'default',
});
const buildingModules = import.meta.glob<BuildingDetail>('../../data/buildings/*.json', {
  eager: true,
  import: 'default',
});

const loadedCampus = Object.values(campusModules)[0];
if (!loadedCampus) throw new Error('data/campus.json が見つかりません');

export const campus: Campus = loadedCampus;

export const buildingDetails: ReadonlyMap<string, BuildingDetail> = new Map(
  Object.values(buildingModules).map((detail) => [detail.building, detail]),
);

export const searchIndex = buildSearchIndex(campus, [...buildingDetails.values()]);

export function findBuilding(id: string): CampusBuilding | undefined {
  return campus.buildings.find((b) => b.id === id);
}

export function findFloor(buildingId: string, floorId: string): Floor | undefined {
  return buildingDetails.get(buildingId)?.floors.find((f) => f.id === floorId);
}

/** 出典の短い表記 */
export function sourceCaption(source: Source): string {
  return source.license ? `© ${source.publisher}` : `${source.publisher}「${source.title}」`;
}

export function sourcesOf(ids: readonly string[]): Source[] {
  return ids
    .map((id) => campus.sources.find((s) => s.id === id))
    .filter((s): s is Source => s !== undefined);
}

/** public/ に置いた画像の URL */
export function assetUrl(src: string): string {
  return import.meta.env.BASE_URL + src;
}
