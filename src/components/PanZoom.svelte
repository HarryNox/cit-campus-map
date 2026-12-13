<!--
  SVG の拡大縮小と移動。viewBox を書き換えるので、拡大しても線や文字がぼやけない。
  1 本指(マウス)のドラッグで移動、2 本指のピンチとホイールで拡大縮小する。
  少しでも動かしたら、指を離したときのクリック(部屋の選択)を取り消す。
-->
<script lang="ts" module>
  import type { Rect } from '../lib/geometry.ts';

  /** この範囲が見えるように寄せる。seq を変えると同じ範囲でも寄せ直す */
  export interface FocusRequest {
    rect: Rect;
    seq: number;
  }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { untrack } from 'svelte';

  interface Props {
    /** 中身の大きさ(viewBox の単位) */
    width: number;
    height: number;
    /** 地図の説明(読み上げ用) */
    label: string;
    focus?: FocusRequest | null;
    /** 最初と「全体を表示」で見せる範囲。省略時は中身の全体 */
    home?: Rect | null;
    /** 全体表示に対する最大の倍率 */
    maxZoom?: number;
    children: Snippet;
  }

  let { width, height, label, focus = null, home = null, maxZoom = 10, children }: Props = $props();

  /** これ以上動いたらドラッグとみなす(画素) */
  const DRAG_THRESHOLD = 6;

  let container: HTMLDivElement | undefined = $state();
  let cw = $state(0);
  let ch = $state(0);
  // 表示の中心(中身の座標)と倍率(1 単位あたりの画素数)
  let cx = $state(0);
  let cy = $state(0);
  let k = $state(1);

  const fitK = $derived(cw > 0 && ch > 0 ? Math.min(cw / width, ch / height) : 1);
  const viewBox = $derived(`${cx - cw / (2 * k)} ${cy - ch / (2 * k)} ${cw / k} ${ch / k}`);

  function clampK(value: number): number {
    return Math.min(Math.max(value, fitK * 0.8), fitK * maxZoom);
  }

  function clampCenter() {
    cx = Math.min(Math.max(cx, 0), width);
    cy = Math.min(Math.max(cy, 0), height);
  }

  function fit() {
    if (home) {
      k = clampK(Math.min(cw / home.width, ch / home.height));
      cx = home.x + home.width / 2;
      cy = home.y + home.height / 2;
    } else {
      k = fitK;
      cx = width / 2;
      cy = height / 2;
    }
  }

  function zoomTo(rect: Rect) {
    // 範囲の 4 倍ほどが画面に入る倍率。全体表示より小さくはしない
    const target = Math.min(cw / Math.max(rect.width * 4, 1), ch / Math.max(rect.height * 4, 1));
    k = clampK(Math.max(target, fitK));
    cx = rect.x + rect.width / 2;
    cy = rect.y + rect.height / 2;
    clampCenter();
  }

  /** 画面上の点 (sx, sy) を固定したまま倍率を変える */
  function zoomAt(sx: number, sy: number, nextK: number) {
    const px = cx + (sx - cw / 2) / k;
    const py = cy + (sy - ch / 2) / k;
    k = clampK(nextK);
    cx = px - (sx - cw / 2) / k;
    cy = py - (sy - ch / 2) / k;
    clampCenter();
  }

  function zoomBy(factor: number) {
    zoomAt(cw / 2, ch / 2, k * factor);
  }

  // 大きさの変化を追う
  $effect(() => {
    if (!container) return;
    const observer = new ResizeObserver(([entry]) => {
      cw = entry.contentRect.width;
      ch = entry.contentRect.height;
    });
    observer.observe(container);
    return () => observer.disconnect();
  });

  // 中身が変わったら全体表示に戻し、寄せる指定があれば寄せる
  let shownContent = '';
  let shownFocus = -1;
  $effect(() => {
    const key = `${width}x${height}`;
    const request = focus;
    if (cw === 0 || ch === 0) return;
    untrack(() => {
      if (request && request.seq !== shownFocus) {
        zoomTo(request.rect);
        shownFocus = request.seq;
      } else if (key !== shownContent) {
        fit();
      } else {
        k = clampK(k);
      }
      shownContent = key;
    });
  });

  // ホイールでの拡大縮小。ページのスクロールを止めるため passive にしない
  $effect(() => {
    if (!container) return;
    const el = container;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      zoomAt(e.clientX - box.left, e.clientY - box.top, k * Math.exp(-e.deltaY * 0.0015));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  // 画面の描画には使わない作業用の値なので、リアクティブにしない
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const pointers = new Map<number, { x: number; y: number }>();
  let moved = 0;
  let suppressClick = false;

  function local(e: PointerEvent): { x: number; y: number } {
    const box = container!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  }

  function onpointerdown(e: PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 1) {
      moved = 0;
      suppressClick = false;
    }
  }

  function onpointermove(e: PointerEvent) {
    const previous = pointers.get(e.pointerId);
    if (!previous) return;
    const current = local(e);
    if (pointers.size === 1) {
      const dx = current.x - previous.x;
      const dy = current.y - previous.y;
      moved += Math.abs(dx) + Math.abs(dy);
      pointers.set(e.pointerId, current);
      if (moved < DRAG_THRESHOLD) return;
      // ドラッグ中は指が地図の外に出ても追う
      if (!container!.hasPointerCapture(e.pointerId)) container!.setPointerCapture(e.pointerId);
      cx -= dx / k;
      cy -= dy / k;
      clampCenter();
      return;
    }
    // 2 本指: 先に置いた 2 本の中点と距離の変化から、移動と倍率を求める
    const [a, b] = [...pointers.entries()].slice(0, 2);
    const before = [a[1], b[1]];
    pointers.set(e.pointerId, current);
    const after = [pointers.get(a[0])!, pointers.get(b[0])!];
    const mid = (p: { x: number; y: number }[]) => ({
      x: (p[0].x + p[1].x) / 2,
      y: (p[0].y + p[1].y) / 2,
    });
    const dist = (p: { x: number; y: number }[]) =>
      Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1;
    const m0 = mid(before);
    const m1 = mid(after);
    moved += DRAG_THRESHOLD;
    zoomAt(m0.x, m0.y, k * (dist(after) / dist(before)));
    cx -= (m1.x - m0.x) / k;
    cy -= (m1.y - m0.y) / k;
    clampCenter();
  }

  function onpointerup(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return;
    if (container?.hasPointerCapture(e.pointerId)) container.releasePointerCapture(e.pointerId);
    if (moved >= DRAG_THRESHOLD) suppressClick = true;
  }

  function onclickcapture(e: MouseEvent) {
    if (suppressClick) {
      e.stopPropagation();
      e.preventDefault();
      suppressClick = false;
    }
  }

  // 地図の操作は中の部屋や建物(ボタン)が受け持つため、外枠のイベントは直接登録する
  $effect(() => {
    if (!container) return;
    const el = container;
    el.addEventListener('pointerdown', onpointerdown);
    el.addEventListener('pointermove', onpointermove);
    el.addEventListener('pointerup', onpointerup);
    el.addEventListener('pointercancel', onpointerup);
    el.addEventListener('click', onclickcapture, true);
    return () => {
      el.removeEventListener('pointerdown', onpointerdown);
      el.removeEventListener('pointermove', onpointermove);
      el.removeEventListener('pointerup', onpointerup);
      el.removeEventListener('pointercancel', onpointerup);
      el.removeEventListener('click', onclickcapture, true);
    };
  });
</script>

<div class="panzoom" bind:this={container}>
  {#if cw > 0 && ch > 0}
    <svg {viewBox} width={cw} height={ch} role="group" aria-label={label}>
      {@render children()}
    </svg>
  {/if}
  <div class="controls">
    <button type="button" aria-label="拡大" onclick={() => zoomBy(1.5)}>+</button>
    <button type="button" aria-label="縮小" onclick={() => zoomBy(1 / 1.5)}>−</button>
    <button type="button" aria-label="全体を表示" onclick={fit}>⤢</button>
  </div>
</div>

<style>
  .panzoom {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    /* 地図ごとに変えられるようにする(フロア図はダークモードで暗くする) */
    background: var(--map-background, #f7f7f5);
  }

  svg {
    display: block;
  }

  .controls {
    position: absolute;
    right: 8px;
    bottom: 8px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .controls button {
    width: 40px;
    height: 40px;
    border: 1px solid #bbb;
    border-radius: 8px;
    background: rgb(255 255 255 / 92%);
    font-size: 1.25rem;
    line-height: 1;
    color: #222;
    cursor: pointer;
  }
</style>
