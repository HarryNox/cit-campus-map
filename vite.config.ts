import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [svelte()],
  test: {
    // materials/ などに置かれたファイルを拾わないよう、対象を限定する
    include: ['src/**/*.test.ts'],
  },
});
