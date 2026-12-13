// 画面の状態と URL の #以降 の対応。ブラウザの「戻る」で前の画面に戻れるようにする

export type Route =
  { view: 'campus' } | { view: 'building'; building: string; floor?: string; room?: string };

/** "#/b/<建物>/<階>/<部屋>" の形を読む。読めない形は全体図として扱う */
export function parseRoute(hash: string): Route {
  const parts = hash
    .replace(/^#\/?/, '')
    .split('/')
    .filter((p) => p !== '')
    .map((p) => {
      try {
        return decodeURIComponent(p);
      } catch {
        return '';
      }
    });
  if (parts[0] !== 'b' || !parts[1]) return { view: 'campus' };
  const route: Route = { view: 'building', building: parts[1] };
  if (parts[2]) route.floor = parts[2];
  if (parts[2] && parts[3]) route.room = parts[3];
  return route;
}

export function formatRoute(route: Route): string {
  if (route.view === 'campus') return '#/';
  const parts = ['b', route.building];
  if (route.floor) {
    parts.push(route.floor);
    if (route.room) parts.push(route.room);
  }
  return '#/' + parts.map(encodeURIComponent).join('/');
}
