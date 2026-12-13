import type { Point, Projection } from './types.ts';

// 1 度あたりの距離(メートル)。キャンパスは数百メートルの範囲なので、基準点での値で平面とみなす
function metersPerDegree(latDeg: number): { lat: number; lon: number } {
  const phi = (latDeg * Math.PI) / 180;
  return {
    lat: 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi),
    lon: 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi),
  };
}

/**
 * 回転だけを済ませた座標(メートル。y は上向き)。
 * 図の上方向(真北から東へ rotationDeg)が +y になるよう、反時計回りに回す。
 */
export function rotateLonLat(
  lon: number,
  lat: number,
  origin: Projection['origin'],
  rotationDeg: number,
): Point {
  const m = metersPerDegree(origin.lat);
  const east = (lon - origin.lon) * m.lon;
  const north = (lat - origin.lat) * m.lat;
  const t = (rotationDeg * Math.PI) / 180;
  return [east * Math.cos(t) - north * Math.sin(t), east * Math.sin(t) + north * Math.cos(t)];
}

/** 緯度経度を全体図の座標(メートル。y は下向き)に変換する */
export function lonLatToMap(lon: number, lat: number, projection: Projection): Point {
  const [x, y] = rotateLonLat(lon, lat, projection.origin, projection.rotationDeg);
  return [x + projection.offset[0], projection.offset[1] - y];
}

/** 全体図の座標(メートル)を緯度経度に戻す(lonLatToMap の逆)。テストと動作確認で使う */
export function mapToLonLat([x, y]: Point, projection: Projection): { lat: number; lon: number } {
  const rx = x - projection.offset[0];
  const ry = projection.offset[1] - y;
  const t = (projection.rotationDeg * Math.PI) / 180;
  const east = rx * Math.cos(t) + ry * Math.sin(t);
  const north = -rx * Math.sin(t) + ry * Math.cos(t);
  const m = metersPerDegree(projection.origin.lat);
  return { lat: projection.origin.lat + north / m.lat, lon: projection.origin.lon + east / m.lon };
}
