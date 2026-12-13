import { describe, expect, it } from 'vitest';
import campusJson from '../../data/campus.json';
import { shownFloor } from './floors.ts';
import type { BuildingDetail, Campus, CampusBuilding } from './types.ts';

function building(floorIds: string[]): CampusBuilding {
  return {
    id: 't',
    name: 'テスト館',
    floors: floorIds.map((id) => ({ id, label: `${id}階` })),
    polygon: [],
    label: [0, 0],
  };
}

function detail(floorIds: string[]): BuildingDetail {
  return {
    building: 't',
    sources: [],
    lastVerified: '2026-12-13',
    verificationNote: '',
    floors: floorIds.map((id) => ({ id, width: 100, height: 100, rooms: [] })),
  };
}

describe('shownFloor', () => {
  const tall = building(['1', '2', '3', '4', '5', '6']);

  it('階の指定がなければ、図のある最も低い階にする', () => {
    expect(shownFloor(tall, detail(['4', '5', '6']))?.id).toBe('4');
  });

  it('順番は建物の階構成で決め、図のデータの並びには左右されない', () => {
    expect(shownFloor(tall, detail(['6', '4', '5']))?.id).toBe('4');
  });

  it('指定された階は、図がなくてもそのまま出す', () => {
    expect(shownFloor(tall, detail(['4', '5', '6']), '1')?.id).toBe('1');
    expect(shownFloor(tall, detail(['4', '5', '6']), '6')?.id).toBe('6');
  });

  it('ない階が指定されたら、指定がないときと同じにする', () => {
    expect(shownFloor(tall, detail(['4', '5', '6']), '99')?.id).toBe('4');
  });

  it('図のない建物は最も低い階、階構成のない建物は階なしにする', () => {
    expect(shownFloor(tall, undefined)?.id).toBe('1');
    expect(shownFloor(building([]), undefined)).toBeUndefined();
  });
});

describe('実データの既定の階', () => {
  const details = import.meta.glob<BuildingDetail>('../../data/buildings/*.json', {
    eager: true,
    import: 'default',
  });
  const byBuilding = new Map(Object.values(details).map((d) => [d.building, d]));

  it('12号館だけが 4階になり、ほかの建物は最も低い階のまま', () => {
    const campus = campusJson as unknown as Campus;
    for (const b of campus.buildings) {
      expect([b.id, shownFloor(b, byBuilding.get(b.id))?.id]).toEqual([
        b.id,
        b.id === '12' ? '4' : b.floors[0]?.id,
      ]);
    }
  });
});
