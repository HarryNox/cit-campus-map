<!-- キャンパス全体図。建物をタップすると選択する。現在地(屋外の目安)を重ねられる -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { campus, routeGraph, searchIndex, sourceCaption, sourcesOf } from '../lib/data.ts';
  import { boundingBox, toSvgPath, toSvgPoints } from '../lib/geometry.ts';
  import { formatEndpoint } from '../lib/graph.ts';
  import {
    nearestEntrance,
    statusMessage,
    trackLocation,
    type LocationStatus,
  } from '../lib/location.ts';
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
    /**
     * 現在地のボタンを出し、「ここから経路」で現在地に最も近い入口を出発地にする。
     * 引数は経路の出発地の値("here:入口ノードID")
     */
    onroutefromhere?: (from: string) => void;
  }

  let { selected, onselect, marks = {}, focus = null, overlay, onroutefromhere }: Props = $props();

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

  // 現在地。追い続ける(watchPosition)のは全体図を表示しているあいだだけで、
  // ボタンをもう一度押すか、この図が画面から消える(別の画面に移る)と止める
  let current: LocationStatus = $state({ kind: 'idle' });
  let stopTracking: (() => void) | undefined;
  let locationFocus: FocusRequest | null = $state(null);
  // 押してから最初に位置が出たときだけ寄せる(歩くたびに図が動かないように)
  let focusPending = false;
  // 位置が出ている(外・精度不足を含む)あいだと取得中は追い続けている。エラーのときは止まっている
  const tracking = $derived(['waiting', 'ok', 'inaccurate', 'outside'].includes(current.kind));
  const locationText = $derived(statusMessage(current));

  function startLocating() {
    stopTracking?.();
    focusPending = true;
    stopTracking = trackLocation({
      geolocation: 'geolocation' in navigator ? navigator.geolocation : undefined,
      secure: window.isSecureContext,
      campus,
      onstatus: (status) => {
        current = status;
        if (status.kind === 'ok' && focusPending) {
          focusPending = false;
          const r = Math.max(status.accuracy, 15);
          locationFocus = {
            rect: { x: status.point[0] - r, y: status.point[1] - r, width: r * 2, height: r * 2 },
            seq: (locationFocus?.seq ?? 0) + 1,
          };
        }
      },
    });
  }

  function stopLocating() {
    stopTracking?.();
    stopTracking = undefined;
    current = { kind: 'idle' };
  }

  $effect(() => () => stopTracking?.());

  function routeFromHere() {
    if (current.kind !== 'ok') return;
    const entrance = nearestEntrance(routeGraph, current.point);
    if (entrance) onroutefromhere?.(formatEndpoint({ kind: 'here', node: entrance.node.id }));
  }

  function onkeydown(e: KeyboardEvent, building: CampusBuilding) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onselect?.(building);
    }
  }
</script>

<div class="campus">
  <div class="map-area">
    <PanZoom
      width={map.width}
      height={map.height}
      {home}
      focus={locationFocus ?? focus}
      label="キャンパス全体図"
    >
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
      {#if current.kind === 'ok'}
        <g class="here" data-testid="current-location">
          <circle
            class="accuracy"
            cx={current.point[0]}
            cy={current.point[1]}
            r={current.accuracy}
          />
          <circle class="dot" cx={current.point[0]} cy={current.point[1]} r="3.2" />
        </g>
      {/if}
    </PanZoom>
    {#if onroutefromhere}
      <button
        type="button"
        class="locate"
        class:active={tracking}
        aria-pressed={tracking}
        onclick={() => (tracking ? stopLocating() : startLocating())}
      >
        <span class="locate-icon" aria-hidden="true"></span>{tracking ? '現在地を止める' : '現在地'}
      </button>
    {/if}
    {#if locationText}
      <div
        class="location-status"
        class:problem={current.kind !== 'ok' && current.kind !== 'waiting'}
        role="status"
        data-testid="location-status"
      >
        <p>{locationText}</p>
        <div class="location-actions">
          {#if current.kind === 'ok'}
            <button type="button" class="primary" onclick={routeFromHere}>ここから経路</button>
          {/if}
          {#if !tracking}
            <button type="button" onclick={() => (current = { kind: 'idle' })}>閉じる</button>
          {/if}
        </div>
      </div>
    {/if}
    <div
      class="compass"
      style:transform={`rotate(${northDeg}deg)`}
      role="img"
      aria-label="北の方向"
    >
      <span>N</span>▲
    </div>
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

  /* 地図と、その上に重ねるボタン・表示。凡例(出典)に重ならないよう、この中で位置を決める */
  .map-area {
    position: relative;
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

  .here {
    pointer-events: none;
  }

  .here .accuracy {
    fill: rgb(21 101 192 / 14%);
    stroke: rgb(21 101 192 / 55%);
    stroke-width: 1px;
    vector-effect: non-scaling-stroke;
  }

  .here .dot {
    fill: #1565c0;
    stroke: #fff;
    stroke-width: 2.5px;
    vector-effect: non-scaling-stroke;
  }

  .locate {
    position: absolute;
    top: 8px;
    right: 8px;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 7px 12px;
    border: 1px solid #1f5fa8;
    border-radius: 999px;
    background: rgb(255 255 255 / 95%);
    color: #1f5fa8;
    font-size: 0.85rem;
    font-weight: 700;
    cursor: pointer;
  }

  .locate.active {
    background: #1f5fa8;
    color: #fff;
  }

  .locate-icon {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    border: 2px solid currentcolor;
    background: radial-gradient(circle, currentcolor 35%, transparent 40%);
  }

  .location-status {
    position: absolute;
    left: 8px;
    right: 56px;
    bottom: 8px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 10px;
    border: 1px solid #9db7d6;
    border-radius: 8px;
    background: rgb(255 255 255 / 96%);
    box-shadow: 0 2px 8px rgb(0 0 0 / 15%);
    font-size: 0.8rem;
    line-height: 1.5;
  }

  .location-status.problem {
    border-color: #e0c060;
    background: rgb(255 248 225 / 97%);
  }

  .location-status p {
    margin: 0;
  }

  .location-actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }

  .location-actions:empty {
    display: none;
  }

  .location-actions button {
    padding: 5px 12px;
    border: 1px solid #bbb;
    border-radius: 6px;
    background: #fff;
    font-size: 0.8rem;
    cursor: pointer;
  }

  .location-actions .primary {
    border-color: #1f5fa8;
    background: #1f5fa8;
    color: #fff;
    font-weight: 700;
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
