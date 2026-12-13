import { describe, expect, it } from 'vitest';
import { formatRoute, parseRoute, type Route } from './route.ts';

describe('route', () => {
  it.each<[string, Route]>([
    ['', { view: 'campus' }],
    ['#/', { view: 'campus' }],
    ['#/b/5', { view: 'building', building: '5' }],
    ['#/b/5/3', { view: 'building', building: '5', floor: '3' }],
    [
      '#/b/8/2/8-2-lecturers',
      { view: 'building', building: '8', floor: '2', room: '8-2-lecturers' },
    ],
    ['#/x/5', { view: 'campus' }],
    ['#/b', { view: 'campus' }],
  ])('「%s」を読む', (hash, route) => {
    expect(parseRoute(hash)).toEqual(route);
  });

  it('書き出した URL を読み戻せる(記号を含む ID も)', () => {
    const route: Route = { view: 'building', building: '13-dining', floor: '1', room: 'a/b c' };
    expect(parseRoute(formatRoute(route))).toEqual(route);
  });

  it('壊れたエスケープでも落ちない', () => {
    expect(parseRoute('#/b/%E0%A4%A')).toEqual({ view: 'campus' });
    expect(parseRoute('#/route?from=%E0%A4%A&to=8101')).toMatchObject({
      view: 'route',
      to: '8101',
    });
  });

  it.each<[string, Route]>([
    ['#/route', { view: 'route', mode: 'stairs' }],
    [
      '#/route?from=5301&to=8101&mode=elevator',
      { view: 'route', from: '5301', to: '8101', mode: 'elevator' },
    ],
    ['#/route?from=5301&mode=xyz', { view: 'route', from: '5301', mode: 'stairs' }],
    ['#/route?to=b%3A1', { view: 'route', to: 'b:1', mode: 'stairs' }],
  ])('経路の URL「%s」を読む', (hash, route) => {
    expect(parseRoute(hash)).toEqual(route);
  });

  it('経路の URL を書き出して読み戻せる', () => {
    const route: Route = {
      view: 'route',
      from: '8-2-lecturers',
      to: 'b:13-dining',
      mode: 'elevator',
    };
    expect(formatRoute(route)).toBe('#/route?from=8-2-lecturers&to=b%3A13-dining&mode=elevator');
    expect(parseRoute(formatRoute(route))).toEqual(route);
  });
});
