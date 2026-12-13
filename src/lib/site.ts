import { describeEndpoint, type PlaceNames } from './directions.ts';
import { parseEndpoint } from './graph.ts';
import type { Route } from './route.ts';

export const SITE_TITLE = '新習志野キャンパスマップ';

/**
 * 画面ごとのページタイトル。ブラウザの履歴・タブと、共有したときの題名に使う
 * (例: "5301（5号館 3階） - 新習志野キャンパスマップ")
 */
export function pageTitle(route: Route, names: PlaceNames): string {
  const page = pageName(route, names);
  return page ? `${page} - ${SITE_TITLE}` : SITE_TITLE;
}

function pageName(route: Route, names: PlaceNames): string | undefined {
  if (route.view === 'campus') return undefined;
  if (route.view === 'route') {
    const from = parseEndpoint(route.from);
    const to = parseEndpoint(route.to);
    if (!from || !to) return '経路';
    const mode = route.mode === 'elevator' ? '（エレベーター）' : '';
    return `${describeEndpoint(from, names).title} → ${describeEndpoint(to, names).title} の経路${mode}`;
  }
  if (!names.hasBuilding(route.building)) return undefined;
  const building = names.building(route.building);
  const room = route.room ? names.room(route.room) : undefined;
  if (room && room.building === route.building) {
    return `${room.label}（${building} ${names.floor(room.building, room.floor)}）`;
  }
  return route.floor ? `${building} ${names.floor(route.building, route.floor)}` : building;
}
