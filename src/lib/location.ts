// 屋外の現在地。緯度経度を全体図の座標に変え、キャンパスの内外・精度・近くの建物を判定する。
// 位置は端末の中だけで使い、送信も保存もしない(このファイルにも、画面にも保存の処理はない)
import { campusPosition, type RouteGraph } from './graph.ts';
import { distanceToPolygon, pointInPolygon } from './geometry.ts';
import { lonLatToMap } from './projection.ts';
import type { Campus, CampusBuilding, GraphNode, Point } from './types.ts';

/** これより誤差(精度の半径、メートル)が大きい位置は表示しない */
export const MAX_ACCURACY_M = 50;
/** 敷地の外でも、この距離(メートル)までは構内とみなす(門の前の歩道など) */
export const CAMPUS_MARGIN_M = 30;
/** この距離(メートル)までの建物を「付近」として名前を出す */
export const NEAR_BUILDING_M = 25;
/** 1 回の位置の取得を待つ時間(ミリ秒) */
export const POSITION_TIMEOUT_MS = 20000;

/** 端末から得た位置 */
export interface Fix {
  lat: number;
  lon: number;
  /** 誤差の半径(メートル) */
  accuracy: number;
}

export type LocationResult =
  /** 全体図に出せる位置 */
  | { kind: 'ok'; point: Point; accuracy: number; near?: CampusBuilding }
  /** キャンパスの外。distance は敷地までの距離(メートル) */
  | { kind: 'outside'; distance: number; accuracy: number }
  /** 誤差が大きく、出せない */
  | { kind: 'inaccurate'; accuracy: number };

export type LocationStatus =
  | { kind: 'idle' }
  /** 取得中(許可の確認を含む) */
  | { kind: 'waiting' }
  /** 位置情報が使えない。insecure は HTTPS でないページ */
  | { kind: 'unsupported'; reason: 'api' | 'insecure' }
  | { kind: 'denied' }
  | { kind: 'unavailable' }
  | { kind: 'timeout' }
  | LocationResult;

/** 位置の近くの建物。中にいればその建物、外なら NEAR_BUILDING_M 以内で最も近い建物 */
export function nearBuilding(point: Point, campus: Campus): CampusBuilding | undefined {
  let best: { building: CampusBuilding; distance: number } | undefined;
  for (const building of campus.buildings) {
    if (
      pointInPolygon(point, building.polygon) &&
      !(building.holes ?? []).some((hole) => pointInPolygon(point, hole))
    ) {
      return building;
    }
    const distance = distanceToPolygon(point, building.polygon);
    if (distance <= NEAR_BUILDING_M && (!best || distance < best.distance)) {
      best = { building, distance };
    }
  }
  return best?.building;
}

/** 端末の位置を全体図の上の位置として判定する */
export function classifyFix(fix: Fix, campus: Campus): LocationResult {
  const point = lonLatToMap(fix.lon, fix.lat, campus.map.projection);
  const distance = distanceToPolygon(point, campus.site);
  // 誤差を見込んでも敷地から離れているなら、精度が悪くても外と言える
  if (distance > CAMPUS_MARGIN_M + Math.max(fix.accuracy, 0)) {
    return { kind: 'outside', distance, accuracy: fix.accuracy };
  }
  if (!(fix.accuracy <= MAX_ACCURACY_M)) return { kind: 'inaccurate', accuracy: fix.accuracy };
  if (distance > CAMPUS_MARGIN_M) return { kind: 'outside', distance, accuracy: fix.accuracy };
  return { kind: 'ok', point, accuracy: fix.accuracy, near: nearBuilding(point, campus) };
}

function roundMeters(value: number): number {
  return value < 10 ? Math.max(1, Math.round(value)) : Math.round(value / 5) * 5;
}

function formatDistance(meters: number): string {
  return meters >= 1000 ? `約 ${(meters / 1000).toFixed(1)} km` : `約 ${roundMeters(meters)} m`;
}

/** 状態の説明。idle は空 */
export function statusMessage(status: LocationStatus): string {
  switch (status.kind) {
    case 'idle':
      return '';
    case 'waiting':
      return '現在地を調べています…';
    case 'unsupported':
      return status.reason === 'insecure'
        ? 'このページでは位置情報を使えません（HTTPS のページで開いてください）。'
        : 'このブラウザは位置情報に対応していません。';
    case 'denied':
      return '位置情報の利用が許可されていません。ブラウザや端末の設定でこのサイトに位置情報を許可してから、もう一度押してください。';
    case 'unavailable':
      return '現在地を取得できませんでした。端末の位置情報（GPS）がオンになっているか確かめてください。';
    case 'timeout':
      return '時間内に現在地を取得できませんでした。屋外の空が見える場所で、もう一度押してください。';
    case 'outside':
      return `キャンパスの外にいるようです（敷地まで${formatDistance(status.distance)}）。現在地はキャンパスの中でだけ表示します。`;
    case 'inaccurate':
      return `位置の誤差が大きいため表示していません（誤差 ${formatDistance(status.accuracy)}）。屋外で少し待つと精度が上がることがあります。`;
    case 'ok':
      return `${status.near ? `${status.near.name}付近` : '現在地'}（誤差 ${formatDistance(status.accuracy)}）。屋外での目安です。`;
  }
}

/** 全体図の上の位置に最も近い建物の入口(経路網の entrance ノード) */
export function nearestEntrance(
  graph: RouteGraph,
  point: Point,
): { node: GraphNode; distance: number } | undefined {
  let best: { node: GraphNode; distance: number } | undefined;
  for (const node of graph.nodes.values()) {
    if (node.kind !== 'entrance') continue;
    const at = campusPosition(node);
    if (!at) continue;
    const distance = Math.hypot(at[0] - point[0], at[1] - point[1]);
    if (!best || distance < best.distance) best = { node, distance };
  }
  return best;
}

// GeolocationPositionError の code。ブラウザ外(テスト)では定数のプロパティがないため数値で比べる
const PERMISSION_DENIED = 1;
const TIMEOUT = 3;

/** 使う Geolocation API の部分(テストで差し替える) */
export type GeolocationLike = Pick<
  Geolocation,
  'watchPosition' | 'clearWatch' | 'getCurrentPosition'
>;

export interface TrackOptions {
  /** navigator.geolocation。ないときは非対応 */
  geolocation: GeolocationLike | undefined;
  /** HTTPS(または localhost)のページか */
  secure: boolean;
  campus: Campus;
  onstatus: (status: LocationStatus) => void;
  /** 1 回だけ取得する(追い続けない) */
  once?: boolean;
  timeoutMs?: number;
}

/**
 * 現在地を取得し、状態が変わるたびに onstatus を呼ぶ。返す関数で止める。
 * 追い続ける(watchPosition)ときは、一度位置が出たあとの一時的な取得失敗は無視して前の位置を残す
 */
export function trackLocation({
  geolocation,
  secure,
  campus,
  onstatus,
  once = false,
  timeoutMs = POSITION_TIMEOUT_MS,
}: TrackOptions): () => void {
  if (!secure) {
    onstatus({ kind: 'unsupported', reason: 'insecure' });
    return () => {};
  }
  if (!geolocation) {
    onstatus({ kind: 'unsupported', reason: 'api' });
    return () => {};
  }
  let stopped = false;
  let hasFix = false;
  let watchId: number | undefined;
  const stop = () => {
    stopped = true;
    if (watchId !== undefined) geolocation.clearWatch(watchId);
    watchId = undefined;
  };
  const success = (position: GeolocationPosition) => {
    if (stopped) return;
    hasFix = true;
    const { latitude, longitude, accuracy } = position.coords;
    onstatus(classifyFix({ lat: latitude, lon: longitude, accuracy }, campus));
    if (once) stop();
  };
  const failure = (error: GeolocationPositionError) => {
    if (stopped) return;
    if (error.code === PERMISSION_DENIED) {
      stop();
      onstatus({ kind: 'denied' });
      return;
    }
    if (hasFix && !once) return;
    stop();
    onstatus({ kind: error.code === TIMEOUT ? 'timeout' : 'unavailable' });
  };
  onstatus({ kind: 'waiting' });
  const options: PositionOptions = {
    enableHighAccuracy: true,
    timeout: timeoutMs,
    maximumAge: 5000,
  };
  if (once) geolocation.getCurrentPosition(success, failure, options);
  else watchId = geolocation.watchPosition(success, failure, options);
  return stop;
}
