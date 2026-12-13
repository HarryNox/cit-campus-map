// 建物の画面に出す階を決める
import type { BuildingDetail, CampusBuilding, FloorRef } from './types.ts';

/**
 * 表示する階。検索や URL で指定された階があればそれに、なければ図のある最も低い階にする
 * (12号館は 4〜6階しか図がないため)。図が 1 つもない建物は最も低い階
 */
export function shownFloor(
  building: CampusBuilding,
  detail: BuildingDetail | undefined,
  floorId?: string,
): FloorRef | undefined {
  return (
    building.floors.find((f) => f.id === floorId) ??
    building.floors.find((f) => detail?.floors.some((d) => d.id === f.id)) ??
    building.floors[0]
  );
}
