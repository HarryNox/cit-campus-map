<!-- キャンパス全体図。建物をタップすると選択する -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { campus, searchIndex, sourceCaption, sourcesOf } from '../lib/data.ts';
  import { boundingBox, toSvgPath, toSvgPoints } from '../lib/geometry.ts';
  import type { CampusBuilding } from '../lib/types.ts';
  import PanZoom, { type FocusRequest } from './PanZoom.svelte';

  interface Props {
    selected?: string;
    /** 建物のタップ。省略すると建物は選べない(経路の表示用) */
    onselect?: (building: CampusBuilding) => void;
    /** 経路の出発地・目的地の建物 */
    marks?: Partial<Record<string, 'from' | 'to'>>;
    focus?: FocusRequest | null;
    /** 建物の上に重ねて描くもの(経路の線など) */
    overlay?: Snippet;
  }

  let { selected, onselect, marks = {}, focus = null, overlay }: Props = $props();

  const { map } = campus;
  // 図の上方向は真北から東へ rotationDeg 回っているので、方位記号は逆に回す
  const northDeg = -map.projection.rotationDeg;
  const caption = sourcesOf(map.sources).map(sourceCaption).join('、');
  // 最初は案内の対象の建物が収まる範囲を見せる(学生寮のある東側は外す)
  const MARGIN = 8;
  const box = boundingBox(campus.buildings.filter((b) => !b.outOfScope).flatMap((b) => b.polygon));
  const home = {
    x: box.x - MARGIN,
    y: box.y - MARGIN,
    width: box.width + MARGIN * 2,
    height: box.height + MARGIN * 2,
  };

  function onkeydown(e: KeyboardEvent, building: CampusBuilding) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onselect?.(building);
    }
  }
</script>

<div class="campus">
  <PanZoom width={map.width} height={map.height} {home} {focus} label="キャンパス全体図">
    <polygon class="site" points={toSvgPoints(campus.site)} />
    <!-- 名前が中庭(穴)の上にくる建物もあるため、名前のタップでも建物を選べるようにまとめる -->
    {#each campus.buildings as building (building.id)}
      {@const d = toSvgPath([building.polygon, ...(building.holes ?? [])])}
      {@const text = building.mapLabel ?? building.name}
      {#if building.outOfScope || !onselect}
        <g
          class="building"
          class:out={building.outOfScope}
          class:has-data={!building.outOfScope && searchIndex.buildingsWithData.has(building.id)}
          class:mark-from={marks[building.id] === 'from'}
          class:mark-to={marks[building.id] === 'to'}
          data-building={building.outOfScope ? undefined : building.id}
        >
          <path {d} />
          <text x={building.label[0]} y={building.label[1]}>{text}</text>
        </g>
      {:else}
        <g
          class="building"
          class:has-data={searchIndex.buildingsWithData.has(building.id)}
          class:selected={building.id === selected}
          role="button"
          tabindex="0"
          aria-label={`${building.name}${building.description ? `（${building.description}）` : ''}`}
          data-building={building.id}
          onclick={() => onselect?.(building)}
          onkeydown={(e) => onkeydown(e, building)}
        >
          <path {d} />
          <text x={building.label[0]} y={building.label[1]}>{text}</text>
        </g>
      {/if}
    {/each}
    {@render overlay?.()}
  </PanZoom>
  <div class="compass" style:transform={`rotate(${northDeg}deg)`} role="img" aria-label="北の方向">
    <span>N</span>▲
  </div>
  <p class="legend">
    <!-- 経路の表示(建物を選べないとき)は凡例を省き、出典だけを出す -->
    {#if onselect}<span class="swatch"></span>フロア図あり{/if}
    <span class="caption">地図: {caption}</span>
  </p>
</div>

<style>
  .campus {
    position: relative;
    height: 100%;
    display: flex;
    flex-direction: column;
  }

  .campus > :global(.panzoom) {
    flex: 1;
    min-height: 0;
  }

  .site {
    fill: #e6f0dc;
    stroke: #a9c79a;
    stroke-width: 0.8;
  }

  .building {
    cursor: pointer;
    outline: none;
  }

  .building path {
    fill: #d5d8e0;
    stroke: #687086;
    stroke-width: 0.6;
    fill-rule: evenodd;
  }

  .building.has-data path {
    fill: #9fc3ea;
    stroke: #2c5c8f;
  }

  .building:hover path,
  .building:focus-visible path {
    fill: #f6d38b;
  }

  .building.selected path {
    fill: #f2b84b;
    stroke: #8a5a00;
    stroke-width: 1.2;
  }

  .building text {
    font-size: 7.5px;
    font-weight: 600;
    text-anchor: middle;
    dominant-baseline: middle;
    fill: #1d2433;
    stroke: #fff;
    stroke-width: 1.6px;
    paint-order: stroke;
  }

  .building.out,
  .building:not([role]) {
    cursor: default;
  }

  .building.mark-from path {
    fill: #b9e3c6;
    stroke: #1e8c46;
    stroke-width: 1.2;
  }

  .building.mark-to path {
    fill: #f6c1c1;
    stroke: #d63031;
    stroke-width: 1.2;
  }

  .building.out path {
    fill: #ececec;
    stroke: #bbb;
  }

  .building.out text {
    fill: #888;
    font-weight: 400;
    font-size: 6px;
  }

  .compass {
    position: absolute;
    top: 8px;
    left: 8px;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: rgb(255 255 255 / 90%);
    border: 1px solid #bbb;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-size: 0.6rem;
    line-height: 1;
    color: #c0392b;
    pointer-events: none;
  }

  .compass span {
    color: #222;
    font-weight: 700;
  }

  .legend {
    margin: 0;
    padding: 4px 8px;
    font-size: 0.75rem;
    color: #444;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 6px;
    border-top: 1px solid #ddd;
    background: #fff;
  }

  .swatch {
    display: inline-block;
    width: 12px;
    height: 12px;
    background: #9fc3ea;
    border: 1px solid #2c5c8f;
  }

  .caption {
    margin-left: auto;
    color: #666;
  }
</style>
