import { svelte } from '@sveltejs/vite-plugin-svelte';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

const THEME_COLOR = '#1f5fa8';

export default defineConfig({
  plugins: [
    svelte(),
    VitePWA({
      // 新しい版を見つけたら画面に知らせ、利用者が押したときに切り替える(src/components/UpdateNotice.svelte)。
      // 自動で再読み込みすると、経路を調べている途中で画面が変わってしまうため
      registerType: 'prompt',
      // 登録は UpdateNotice.svelte で virtual:pwa-register を使って行う
      injectRegister: false,
      // マニフェストとそのアイコンはプラグインがキャッシュの対象に加える。それ以外の画像はここで足す
      includeAssets: ['icons/apple-touch-icon.png'],
      manifest: {
        name: '新習志野キャンパスマップ（非公式）',
        short_name: 'キャンパスマップ',
        description:
          '千葉工業大学 新習志野キャンパスの建物・教室の場所と行き方を調べられる非公式のマップ',
        lang: 'ja',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: THEME_COLOR,
        background_color: '#ffffff',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // 地図データ(data/*.json)はビルドで JS に含まれるため、JS をキャッシュすればオフラインでも使える
        globPatterns: ['**/*.{js,css,html,svg}'],
        // URL の # 以降で画面を切り替えるので、どのページも index.html で開く
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  test: {
    // materials/ などに置かれたファイルを拾わないよう、対象を限定する
    include: ['src/**/*.test.ts'],
  },
});
