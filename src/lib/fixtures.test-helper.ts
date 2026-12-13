// テスト用の小さな地図データ
import type {
  BuildingDetail,
  Campus,
  FloorShape,
  GraphEdge,
  GraphNode,
  Point,
  RouteGraphData,
} from './types.ts';

export const square = (x: number, y: number, size = 10): Point[] => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y + size],
];

/** 5号館の階の図形: 外形、東の階段(60, 20)、さらに東のエレベーター(90, 20) */
const shapes5 = (): FloorShape[] => [
  { kind: 'outline', polygon: square(0, 0, 100) },
  { kind: 'stairs', polygon: square(55, 15), label: '東階段' },
  { kind: 'elevator', polygon: square(85, 15) },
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
          width: 100,
          height: 100,
          shapes: shapes5(),
          rooms: [
            { id: '5301', number: '5301', polygon: square(0, 0) },
            { id: '5302', number: '5302', polygon: square(10, 0) },
            {
              id: '5-3-wc',
              name: 'トイレ（男）',
              kind: 'toilet',
              mapLabel: 'WC\n(男)',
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
          width: 100,
          height: 100,
          shapes: [{ kind: 'outline', polygon: square(0, 0, 100) }],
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

/**
 * 経路のテスト用。5号館に 1階を足し(3階との 2 階建てとして扱う)、経路網を作る。
 * 縮尺は 0.1 m/画素(10 画素 = 1 m)
 */
export function makeRoutingFixture(): {
  campus: Campus;
  details: BuildingDetail[];
  graph: RouteGraphData;
} {
  const campus = makeCampus();
  const details = makeDetails();
  for (const detail of details) {
    for (const floor of detail.floors) floor.metersPerPixel = 0.1;
  }
  details[0].floors.unshift({
    id: '1',
    width: 100,
    height: 100,
    shapes: shapes5(),
    metersPerPixel: 0.1,
    rooms: [{ id: '5101', number: '5101', polygon: square(0, 0) }],
  });
  const n = (
    id: string,
    kind: GraphNode['kind'],
    building: string | undefined,
    floor: string | undefined,
    x: number,
    y: number,
    extra: Partial<GraphNode> = {},
  ): GraphNode => ({
    id,
    kind,
    ...(building ? { building } : {}),
    ...(floor ? { floor } : {}),
    x,
    y,
    ...extra,
  });
  const walk = (from: string, to: string): GraphEdge => ({ from, to, kind: 'walk' });
  const nodes: GraphNode[] = [
    // 5号館 3階: 廊下の西から 5301・5302・トイレの扉、東に階段、さらに東にエレベーター
    n('5-3-c1', 'corridor', '5', '3', 5, 15),
    n('5-3-c2', 'corridor', '5', '3', 15, 15),
    n('5-3-c3', 'corridor', '5', '3', 25, 15),
    n('5-3-c4', 'corridor', '5', '3', 60, 15),
    n('5-3-c5', 'corridor', '5', '3', 90, 15),
    n('5-3-d-5301', 'door', '5', '3', 5, 10, { room: '5301' }),
    n('5-3-d-5302', 'door', '5', '3', 15, 10, { room: '5302' }),
    n('5-3-d-wc', 'door', '5', '3', 25, 10, { room: '5-3-wc' }),
    n('5-3-s', 'stairs', '5', '3', 60, 20, { shaft: '5-st', name: '東階段' }),
    n('5-3-ev', 'elevator', '5', '3', 90, 20, { shaft: '5-ev', name: 'エレベーター' }),
    // 5号館 1階
    n('5-1-c1', 'corridor', '5', '1', 5, 15),
    n('5-1-c4', 'corridor', '5', '1', 60, 15),
    n('5-1-c5', 'corridor', '5', '1', 90, 15),
    n('5-1-d-5101', 'door', '5', '1', 5, 10, { room: '5101' }),
    n('5-1-s', 'stairs', '5', '1', 60, 20, { shaft: '5-st', name: '東階段' }),
    n('5-1-ev', 'elevator', '5', '1', 90, 20, { shaft: '5-ev', name: 'エレベーター' }),
    n('5-1-en', 'entrance', '5', '1', 60, 50, { campus: [20, 30], name: '南口', estimated: true }),
    // 8号館 1階
    n('8-1-c1', 'corridor', '8', '1', 5, 15),
    n('8-1-c2', 'corridor', '8', '1', 15, 15),
    n('8-1-c3', 'corridor', '8', '1', 25, 15),
    n('8-1-d-8101', 'door', '8', '1', 5, 10, { room: '8101' }),
    n('8-1-d-8103', 'door', '8', '1', 15, 10, { room: '8103' }),
    n('8-1-d-lect', 'door', '8', '1', 25, 10, { room: '8-1-lecturers' }),
    n('8-1-en', 'entrance', '8', '1', 15, 50, { campus: [55, 30], name: '北口' }),
    // 屋外と、図のない 1号館の入口
    n('o-1', 'outdoor', undefined, undefined, 40, 40),
    n('1-en', 'entrance', '1', undefined, 20, 45, { name: '入口' }),
  ];
  const edges: GraphEdge[] = [
    walk('5-3-c1', '5-3-c2'),
    walk('5-3-c2', '5-3-c3'),
    walk('5-3-c3', '5-3-c4'),
    walk('5-3-c4', '5-3-c5'),
    walk('5-3-d-5301', '5-3-c1'),
    walk('5-3-d-5302', '5-3-c2'),
    walk('5-3-d-wc', '5-3-c3'),
    walk('5-3-s', '5-3-c4'),
    walk('5-3-ev', '5-3-c5'),
    walk('5-1-c1', '5-1-c4'),
    walk('5-1-c4', '5-1-c5'),
    walk('5-1-d-5101', '5-1-c1'),
    walk('5-1-s', '5-1-c4'),
    walk('5-1-ev', '5-1-c5'),
    walk('5-1-en', '5-1-c4'),
    walk('8-1-c1', '8-1-c2'),
    walk('8-1-c2', '8-1-c3'),
    walk('8-1-d-8101', '8-1-c1'),
    walk('8-1-d-8103', '8-1-c2'),
    walk('8-1-d-lect', '8-1-c3'),
    walk('8-1-en', '8-1-c2'),
    { from: '5-3-s', to: '5-1-s', kind: 'stairs' },
    { from: '5-3-ev', to: '5-1-ev', kind: 'elevator' },
    { from: '5-1-en', to: 'o-1', kind: 'outdoor' },
    { from: 'o-1', to: '8-1-en', kind: 'outdoor' },
    { from: 'o-1', to: '1-en', kind: 'outdoor' },
  ];
  return { campus, details, graph: { nodes, edges } };
}

/**
 * 図のない階をはさむ縦の接続のテスト用。1号館を 3 階建てにし、図のない 1階の入口(1-en)から、
 * 図のある 2階の階段・エレベーターへ推定の縦のエッジで上がれるようにする。3階に 1301 がある
 */
export function addUpperFloorsToBuilding1(fixture: ReturnType<typeof makeRoutingFixture>): void {
  const building = fixture.campus.buildings.find((b) => b.id === '1')!;
  building.floors = [
    { id: '1', label: '1階' },
    { id: '2', label: '2階' },
    { id: '3', label: '3階' },
  ];
  const floor = (id: string, rooms: BuildingDetail['floors'][number]['rooms']) => ({
    id,
    width: 100,
    height: 100,
    metersPerPixel: 0.1,
    shapes: shapes5(),
    rooms,
  });
  fixture.details.push({
    building: '1',
    lastVerified: '2026-12-13',
    verificationNote: 'テスト',
    sources: ['plans'],
    floors: [floor('2', []), floor('3', [{ id: '1301', number: '1301', polygon: square(0, 0) }])],
  });
  const note = '1階の図がないため、入口から階段・EV で上がるとみた';
  fixture.graph.nodes.push(
    { id: '1-2-c', kind: 'corridor', building: '1', floor: '2', x: 60, y: 15 },
    {
      id: '1-2-s',
      kind: 'stairs',
      building: '1',
      floor: '2',
      x: 60,
      y: 20,
      shaft: '1-st',
      name: '東階段',
    },
    {
      id: '1-2-ev',
      kind: 'elevator',
      building: '1',
      floor: '2',
      x: 90,
      y: 20,
      shaft: '1-ev',
      name: 'エレベーター',
    },
    { id: '1-3-c', kind: 'corridor', building: '1', floor: '3', x: 60, y: 15 },
    { id: '1-3-d-1301', kind: 'door', building: '1', floor: '3', x: 5, y: 10, room: '1301' },
    {
      id: '1-3-s',
      kind: 'stairs',
      building: '1',
      floor: '3',
      x: 60,
      y: 20,
      shaft: '1-st',
      name: '東階段',
    },
    {
      id: '1-3-ev',
      kind: 'elevator',
      building: '1',
      floor: '3',
      x: 90,
      y: 20,
      shaft: '1-ev',
      name: 'エレベーター',
    },
  );
  fixture.graph.edges.push(
    { from: '1-2-s', to: '1-2-c', kind: 'walk' },
    { from: '1-2-ev', to: '1-2-c', kind: 'walk' },
    { from: '1-3-s', to: '1-3-c', kind: 'walk' },
    { from: '1-3-ev', to: '1-3-c', kind: 'walk' },
    { from: '1-3-d-1301', to: '1-3-c', kind: 'walk' },
    { from: '1-2-s', to: '1-3-s', kind: 'stairs' },
    { from: '1-2-ev', to: '1-3-ev', kind: 'elevator' },
    { from: '1-en', to: '1-2-s', kind: 'stairs', estimated: true, note },
    { from: '1-en', to: '1-2-ev', kind: 'elevator', estimated: true, note },
  );
}
