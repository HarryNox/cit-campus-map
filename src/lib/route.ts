// 画面の状態と URL の #以降 の対応。ブラウザの「戻る」で前の画面に戻れるようにする
import type { RouteMode } from './graph.ts';

export type Route =
  | { view: 'campus' }
  | { view: 'building'; building: string; floor?: string; room?: string }
  /** 経路案内。from・to は部屋 ID か "b:建物ID"(graph.ts の formatEndpoint) */
  | { view: 'route'; from?: string; to?: string; mode: RouteMode };

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return '';
  }
}

/**
 * "#/b/<建物>/<階>/<部屋>" と "#/route?from=<出発>&to=<目的>&mode=<stairs|elevator>" の形を読む。
 * 読めない形は全体図として扱う
 */
export function parseRoute(hash: string): Route {
  const body = hash.replace(/^#\/?/, '');
  const queryAt = body.indexOf('?');
  const path = queryAt >= 0 ? body.slice(0, queryAt) : body;
  const parts = path
    .split('/')
    .filter((p) => p !== '')
    .map(decode);
  if (parts[0] === 'route') {
    let params: URLSearchParams;
    try {
      params = new URLSearchParams(queryAt >= 0 ? body.slice(queryAt + 1) : '');
    } catch {
      params = new URLSearchParams();
    }
    const route: Route = {
      view: 'route',
      mode: params.get('mode') === 'elevator' ? 'elevator' : 'stairs',
    };
    const from = params.get('from')?.trim();
    const to = params.get('to')?.trim();
    if (from) route.from = from;
    if (to) route.to = to;
    return route;
  }
  if (parts[0] !== 'b' || !parts[1]) return { view: 'campus' };
  const route: Route = { view: 'building', building: parts[1] };
  if (parts[2]) route.floor = parts[2];
  if (parts[2] && parts[3]) route.room = parts[3];
  return route;
}

export function formatRoute(route: Route): string {
  if (route.view === 'campus') return '#/';
  if (route.view === 'route') {
    const params = new URLSearchParams();
    if (route.from) params.set('from', route.from);
    if (route.to) params.set('to', route.to);
    params.set('mode', route.mode);
    return `#/route?${params.toString()}`;
  }
  const parts = ['b', route.building];
  if (route.floor) {
    parts.push(route.floor);
    if (route.room) parts.push(route.room);
  }
  return '#/' + parts.map(encodeURIComponent).join('/');
}
