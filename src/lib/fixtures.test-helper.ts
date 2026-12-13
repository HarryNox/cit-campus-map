// テスト用の小さな地図データ
import type { BuildingDetail, Campus, Point } from './types.ts';

export const square = (x: number, y: number, size = 10): Point[] => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y + size],
];

export function makeCampus(): Campus {
  return {
    lastVerified: '2026-12-13',
    verificationNote: 'テスト',
    sources: [
      { id: 'plans', title: '案内図', publisher: '大学' },
      { id: 'osm', title: 'OSM', publisher: 'OSM', license: 'ODbL' },
    ],
    map: {
      width: 100,
      height: 100,
      projection: { origin: { lat: 35, lon: 140 }, rotationDeg: 0, offset: [0, 0] },
      sources: ['osm'],
    },
    site: square(0, 0, 100),
    buildings: [
      {
        id: '5',
        name: '5号館',
        number: 5,
        description: '講義棟',
        floors: [
          { id: '1', label: '1階' },
          { id: '3', label: '3階' },
        ],
        polygon: square(10, 10, 20),
        label: [20, 20],
      },
      {
        id: '8',
        name: '8号館',
        number: 8,
        floors: [{ id: '1', label: '1階' }],
        polygon: square(50, 10, 20),
        label: [60, 20],
      },
      {
        id: '1',
        name: '1号館',
        number: 1,
        aliases: ['千葉工大会館'],
        floors: [{ id: '1', label: '1階' }],
        polygon: square(10, 50, 20),
        label: [20, 60],
      },
      {
        id: 'dorm',
        name: '寮',
        floors: [],
        polygon: square(50, 50, 20),
        label: [60, 60],
        outOfScope: true,
      },
    ],
  };
}

export function makeDetails(): BuildingDetail[] {
  return [
    {
      building: '5',
      lastVerified: '2026-12-13',
      verificationNote: 'テスト',
      sources: ['plans'],
      floors: [
        {
          id: '3',
          image: { src: 'floors/5-3.webp', width: 100, height: 100 },
          rooms: [
            { id: '5301', number: '5301', polygon: square(0, 0) },
            { id: '5302', number: '5302', polygon: square(10, 0) },
            {
              id: '5-3-wc',
              name: 'トイレ（男）',
              aliases: ['WC', 'お手洗い'],
              polygon: square(20, 0),
            },
          ],
        },
      ],
    },
    {
      building: '8',
      lastVerified: '2026-12-13',
      verificationNote: 'テスト',
      sources: ['plans'],
      floors: [
        {
          id: '1',
          image: { src: 'floors/8-1.webp', width: 100, height: 100 },
          rooms: [
            { id: '8101', number: '8101', polygon: square(0, 0) },
            {
              id: '8103',
              number: '8103',
              name: 'コンピュータ演習室1',
              polygon: square(10, 0),
            },
            { id: '8-1-lecturers', name: '講師控室', polygon: square(20, 0) },
          ],
        },
      ],
    },
  ];
}
