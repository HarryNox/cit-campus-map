import { describe, expect, it } from 'vitest';
import indexHtml from '../../index.html?raw';
import { SITE_TITLE } from './site';

describe('SITE_TITLE', () => {
  // タイトルは index.html にも直接書いているため、片方だけの変更を検出する
  it('index.html の <title> と一致する', () => {
    expect(indexHtml).toContain(`<title>${SITE_TITLE}</title>`);
  });
});
