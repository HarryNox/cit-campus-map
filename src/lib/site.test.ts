import { describe, expect, it } from 'vitest';
import indexHtml from '../../index.html?raw';
import { placeNames } from './directions.ts';
import { makeRoutingFixture } from './fixtures.test-helper.ts';
import { pageTitle, SITE_TITLE } from './site';

describe('SITE_TITLE', () => {
  // タイトルは index.html にも直接書いているため、片方だけの変更を検出する
  it('index.html の <title> と一致する', () => {
    expect(indexHtml).toContain(`<title>${SITE_TITLE}</title>`);
  });

  it('index.html に共有用のメタ情報(OGP)がある', () => {
    expect(indexHtml).toContain(`<meta property="og:title" content="${SITE_TITLE}" />`);
    expect(indexHtml).toMatch(/<meta\s+property="og:description"\s+content="[^"]+"\s*\/>/);
    expect(indexHtml).toContain('<meta property="og:type" content="website" />');
  });
});

describe('pageTitle', () => {
  const fixture = makeRoutingFixture();
  const names = placeNames(fixture.campus, fixture.details, fixture.graph);
  const t = (page: string) => `${page} - ${SITE_TITLE}`;

  it('全体図はサイト名だけ', () => {
    expect(pageTitle({ view: 'campus' }, names)).toBe(SITE_TITLE);
  });

  it('建物・階・部屋', () => {
    expect(pageTitle({ view: 'building', building: '5' }, names)).toBe(t('5号館'));
    expect(pageTitle({ view: 'building', building: '5', floor: '3' }, names)).toBe(t('5号館 3階'));
    expect(pageTitle({ view: 'building', building: '5', floor: '3', room: '5301' }, names)).toBe(
      t('5301（5号館 3階）'),
    );
    // ない建物はサイト名だけ
    expect(pageTitle({ view: 'building', building: 'x' }, names)).toBe(SITE_TITLE);
  });

  it('経路', () => {
    expect(pageTitle({ view: 'route', mode: 'stairs' }, names)).toBe(t('経路'));
    expect(pageTitle({ view: 'route', from: '5301', to: 'b:8', mode: 'stairs' }, names)).toBe(
      t('5301 → 8号館 の経路'),
    );
    expect(
      pageTitle({ view: 'route', from: 'here:5-1-en', to: '8101', mode: 'elevator' }, names),
    ).toBe(t('5号館 南口 → 8101 の経路（エレベーター）'));
  });
});
