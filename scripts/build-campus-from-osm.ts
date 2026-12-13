// OpenStreetMap の建物輪郭(GeoJSON)から data/campus.json を作る。
// 入力の GeoJSON は materials/ にあり Git の管理対象外のため、CI では実行しない。
// 使い方: node scripts/build-campus-from-osm.ts [GeoJSON のパス]
// 建物の名前・階構成・出典はこのファイルの表で管理する。campus.json を手で直したときは、
// 再生成で上書きされないよう、同じ内容をこの表にも反映すること。
import { readFileSync, writeFileSync } from 'node:fs';
import { boundingBox, representativePoint, signedArea } from '../src/lib/geometry.ts';
import { formatDataJson } from '../src/lib/json-format.ts';
import { lonLatToMap, rotateLonLat } from '../src/lib/projection.ts';
import type { Campus, CampusBuilding, FloorRef, Point, Projection } from '../src/lib/types.ts';

const input = process.argv[2] ?? 'materials/osm-campus-buildings.geojson';
const output = 'data/campus.json';

/** データの最終確認日と確認方法 */
const LAST_VERIFIED = '2026-12-13';
const VERIFICATION_NOTE = '公式資料との照合のみ。現地での確認はまだ行っていない';

/** 公式 MAP の上方向は真北から東へ約 39 度(materials/SOURCES.md の基準点の当てはめによる) */
const ROTATION_DEG = 39;
/** 図の余白(メートル) */
const MARGIN = 12;

function floors(count: number): FloorRef[] {
  return Array.from({ length: count }, (_, i) => ({ id: String(i + 1), label: `${i + 1}階` }));
}

type Meta = Omit<CampusBuilding, 'polygon' | 'holes' | 'label'> & { label?: Point };

// キーは GeoJSON の name。階構成は学生便覧 2026 のキャンパスマップ(用途一覧)による
const BUILDINGS: Record<string, Meta> = {
  '1号館': {
    id: '1',
    name: '1号館',
    number: 1,
    description: '千葉工大会館（大講義室）',
    aliases: ['千葉工大会館'],
    floors: floors(1),
  },
  '2号館': { id: '2', name: '2号館', number: 2, description: '研究棟', floors: floors(9) },
  '3号館': { id: '3', name: '3号館', number: 3, description: '実験棟', floors: floors(3) },
  体育館: {
    id: '4',
    name: '4号館',
    number: 4,
    description: '体育館',
    aliases: ['体育館'],
    mapLabel: '4号館 体育館',
    floors: floors(1),
  },
  '5号館': { id: '5', name: '5号館', number: 5, description: '講義棟', floors: floors(3) },
  '6号館': {
    id: '6',
    name: '6号館',
    number: 6,
    description: '図書館',
    aliases: ['図書館'],
    floors: floors(2),
  },
  '7号館': { id: '7', name: '7号館', number: 7, description: '講義棟', floors: floors(2) },
  '8号館': { id: '8', name: '8号館', number: 8, description: '講義棟', floors: floors(2) },
  // 9号館は階構成が資料で確認できていない
  '9号館': {
    id: '9',
    name: '9号館',
    number: 9,
    description: 'クラフトハウス',
    aliases: ['クラフトハウス'],
    floors: [],
  },
  '10号館': {
    id: '10',
    name: '10号館',
    number: 10,
    description: 'アネックス（学生サポートセンター）',
    aliases: ['アネックス', '学生サポートセンター'],
    floors: floors(2),
  },
  '11号館': {
    id: '11',
    name: '11号館',
    number: 11,
    description: '演習室・工作室',
    floors: floors(3),
  },
  '12号館': {
    id: '12',
    name: '12号館',
    number: 12,
    description: '学生担当・教務担当・保健室・製図室など',
    floors: floors(8),
  },
  食堂棟: {
    id: '13-dining',
    name: '13号館（食堂棟）',
    description: '食堂・多目的ホール',
    aliases: ['食堂棟', '食堂'],
    mapLabel: '食堂棟',
    floors: floors(3),
  },
  '(名称なし・購買棟の位置)': {
    id: '13-shop',
    name: '13号館（購買棟）',
    description: '書籍・文具など',
    aliases: ['購買棟', '購買'],
    mapLabel: '購買棟',
    floors: floors(2),
  },
  桑蓬寮: {
    id: 'dorm-sohou',
    name: '桑蓬寮',
    description: '学生寮（このサイトの案内の対象外）',
    floors: [],
    outOfScope: true,
  },
  椿寮: {
    id: 'dorm-tsubaki',
    name: '椿寮',
    description: '学生寮（このサイトの案内の対象外）',
    floors: [],
    outOfScope: true,
  },
};

const SITE_NAME = '千葉工業大学 新習志野キャンパス(敷地)';

interface Feature {
  properties: { name: string; osm: string };
  geometry: { type: 'Polygon'; coordinates: [number, number][][] };
}

const geojson = JSON.parse(readFileSync(input, 'utf8')) as { features: Feature[] };

function ringOf(coordinates: [number, number][]): [number, number][] {
  // GeoJSON の環は始点と終点が同じ点
  return coordinates.slice(0, -1);
}

const site = geojson.features.find((f) => f.properties.name === SITE_NAME);
if (!site) throw new Error('敷地の輪郭が見つかりません');
const siteRing = ringOf(site.geometry.coordinates[0]);
const origin = {
  lat: siteRing.reduce((s, [, lat]) => s + lat, 0) / siteRing.length,
  lon: siteRing.reduce((s, [lon]) => s + lon, 0) / siteRing.length,
};
const round = (v: number) => Math.round(v * 10) / 10;
origin.lat = Math.round(origin.lat * 1e7) / 1e7;
origin.lon = Math.round(origin.lon * 1e7) / 1e7;

// 全要素を回転し、左上が (MARGIN, MARGIN) になるように平行移動する
const rotated = geojson.features.flatMap((f) =>
  f.geometry.coordinates.flatMap((ring) =>
    ringOf(ring).map(([lon, lat]) => rotateLonLat(lon, lat, origin, ROTATION_DEG)),
  ),
);
const minX = Math.min(...rotated.map(([x]) => x));
const maxX = Math.max(...rotated.map(([x]) => x));
const minY = Math.min(...rotated.map(([, y]) => y));
const maxY = Math.max(...rotated.map(([, y]) => y));
const projection: Projection = {
  origin,
  rotationDeg: ROTATION_DEG,
  offset: [round(MARGIN - minX), round(MARGIN + maxY)],
};

function project(ring: [number, number][]): Point[] {
  const points = ringOf(ring).map(([lon, lat]) => {
    const [x, y] = lonLatToMap(lon, lat, projection);
    return [round(x), round(y)] as Point;
  });
  // 画面座標で時計回りにそろえる
  return signedArea(points) < 0 ? points.reverse() : points;
}

const buildings: CampusBuilding[] = [];
for (const [osmName, meta] of Object.entries(BUILDINGS)) {
  const feature = geojson.features.find((f) => f.properties.name === osmName);
  if (!feature) throw new Error(`GeoJSON に ${osmName} がありません`);
  const [outer, ...inner] = feature.geometry.coordinates;
  const polygon = project(outer);
  const holes = inner.map(project);
  const [lx, ly] = meta.label ?? representativePoint(polygon);
  buildings.push({
    ...meta,
    polygon,
    ...(holes.length > 0 ? { holes } : {}),
    label: [round(lx), round(ly)],
  });
}

const campus: Campus = {
  lastVerified: LAST_VERIFIED,
  verificationNote: VERIFICATION_NOTE,
  sources: [
    {
      id: 'osm',
      title: 'OpenStreetMap',
      publisher: 'OpenStreetMap contributors',
      note: '敷地と建物の輪郭。2026-12-13 取得',
      url: 'https://www.openstreetmap.org/copyright',
      license: 'ODbL 1.0',
    },
    {
      id: 'cit-campus-map-2026',
      title: 'キャンパスマップ（学生便覧 2026 掲載）',
      publisher: '千葉工業大学',
      note: '各建物の階構成と用途',
    },
    {
      id: 'cit-floor-plans',
      title: '新習志野校舎の案内図',
      publisher: '千葉工業大学',
      note: '2025年3月作成と推定。フロア図はこの資料をもとに作図(画像は掲載していない)',
    },
    {
      id: 'cit-library-map',
      title: '新習志野図書館 館内図',
      publisher: '千葉工業大学',
      note: '6号館(図書館)のフロア図はこの館内図をもとに作図(画像は掲載していない)。作成年は不明で、2階の図は古い可能性がある',
      url: 'https://chibatech.ac.jp/about/library/shinnarashino.html',
    },
  ],
  map: {
    width: round(maxX - minX + MARGIN * 2),
    height: round(maxY - minY + MARGIN * 2),
    projection,
    sources: ['osm', 'cit-campus-map-2026'],
  },
  site: project(site.geometry.coordinates[0]),
  buildings,
};

writeFileSync(output, formatDataJson(campus));
const box = boundingBox(campus.site);
console.log(
  `${output} を書き出しました(建物 ${buildings.length} 件、敷地 ${round(box.width)} × ${round(box.height)} m)`,
);
