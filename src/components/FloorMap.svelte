<!-- 1 つの階の図。図形で描いた間取りに部屋の選択の領域を重ね、タップで部屋を選ぶ。経路を重ねることもできる -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { toSvgPoints } from '../lib/geometry.ts';
  import type { Floor, Room } from '../lib/types.ts';
  import FloorPlan, { LEGEND_LABELS, type LegendKey } from './FloorPlan.svelte';
  import PanZoom, { type FocusRequest } from './PanZoom.svelte';

  interface Props {
    floor: Floor;
    /** 読み上げ用の説明(例: "5号館 3階の図") */
    label: string;
    selectedRoom?: string;
    focus?: FocusRequest | null;
    /** 部屋のタップ。省略すると部屋は選べない(経路の表示用) */
    onroom?: (room: Room) => void;
    /** 経路の出発地・目的地の部屋 */
    marks?: Partial<Record<string, 'from' | 'to'>>;
    /** 部屋の上に重ねて描くもの(経路の線など) */
    overlay?: Snippet;
    /** 凡例を開いておく。図の狭い経路の画面では閉じておく */
    legendOpen?: boolean;
  }

  let {
    floor,
    label,
    selectedRoom,
    focus = null,
    onroom,
    marks = {},
    overlay,
    legendOpen = true,
  }: Props = $props();

  /** 凡例の色(floor-palette.css の変数) */
  const SWATCHES: Record<LegendKey, string> = {
    'room-room': 'var(--fp-room)',
    'room-toilet': 'var(--fp-toilet)',
    'room-common': 'var(--fp-common)',
    'shape-outline': 'var(--fp-corridor)',
    'shape-corridor': 'var(--fp-corridor)',
    'shape-stairs': 'var(--fp-stairs)',
    'shape-elevator': 'var(--fp-elevator)',
    'shape-toilet': 'var(--fp-toilet)',
    'shape-void': 'var(--fp-void)',
    'shape-outdoor': 'var(--fp-outdoor)',
    'shape-other': 'var(--fp-other)',
  };

  /** 凡例は、この階に描いたものだけを出す(同じ名前は 1 つにまとめる) */
  const legend = $derived.by(() => {
    const keys: LegendKey[] = [
      ...floor.rooms.map((r): LegendKey => `room-${r.kind ?? 'room'}`),
      ...(floor.shapes ?? []).map((s): LegendKey => `shape-${s.kind}`),
    ];
    const present = (Object.keys(LEGEND_LABELS) as LegendKey[]).filter((key) => keys.includes(key));
    return present
      .filter((key, i) => present.findIndex((k) => LEGEND_LABELS[k] === LEGEND_LABELS[key]) === i)
      .map((key) => ({ key, text: LEGEND_LABELS[key], color: SWATCHES[key] }));
  });

  function roomLabel(room: Room): string {
    return [room.number, room.name].filter(Boolean).join(' ');
  }

  function onkeydown(e: KeyboardEvent, room: Room) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onroom?.(room);
    }
  }
</script>

<div class="floor-map">
  <PanZoom width={floor.width} height={floor.height} {label} {focus}>
    <FloorPlan {floor} />
    {#each floor.rooms as room (room.id)}
      {#if onroom}
        <polygon
          class="room"
          class:selected={room.id === selectedRoom}
          points={toSvgPoints(room.polygon)}
          role="button"
          tabindex="0"
          aria-label={roomLabel(room)}
          aria-pressed={room.id === selectedRoom}
          data-room={room.id}
          onclick={() => onroom(room)}
          onkeydown={(e) => onkeydown(e, room)}
        />
      {:else if marks[room.id]}
        <polygon
          class="room mark {marks[room.id]}"
          points={toSvgPoints(room.polygon)}
          data-room={room.id}
          aria-hidden="true"
        />
      {/if}
    {/each}
    {@render overlay?.()}
  </PanZoom>
  <details class="legend" open={legendOpen}>
    <summary>凡例</summary>
    <ul>
      {#each legend as item (item.key)}
        <li><span class="swatch" style:background={item.color}></span>{item.text}</li>
      {/each}
    </ul>
  </details>
</div>

<style>
  .floor-map {
    position: relative;
    width: 100%;
    height: 100%;
    --map-background: var(--fp-background);
  }

  .room {
    fill: transparent;
    stroke: transparent;
    stroke-width: 3;
    cursor: pointer;
    outline: none;
  }

  .room:hover,
  .room:focus-visible {
    fill: rgb(46 125 220 / 15%);
    stroke: rgb(46 125 220 / 60%);
  }

  .room.selected {
    fill: rgb(255 153 0 / 35%);
    stroke: #e67e00;
    stroke-width: 5;
    animation: pulse 1.6s ease-in-out 3;
  }

  .room.mark {
    cursor: default;
    stroke-width: 4;
  }

  .room.mark.from {
    fill: rgb(30 140 70 / 22%);
    stroke: #1e8c46;
  }

  .room.mark.to {
    fill: rgb(214 48 49 / 20%);
    stroke: #d63031;
  }

  @keyframes pulse {
    50% {
      fill: rgb(255 153 0 / 60%);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .room.selected {
      animation: none;
    }
  }

  .legend {
    position: absolute;
    top: 6px;
    left: 6px;
    max-width: calc(100% - 64px);
    padding: 2px 6px;
    border: 1px solid var(--fp-wall);
    border-radius: 6px;
    background: color-mix(in srgb, var(--fp-background) 88%, transparent);
    color: var(--fp-room-text);
    font-size: 0.7rem;
  }

  .legend summary {
    cursor: pointer;
    font-weight: 700;
  }

  .legend ul {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 8px;
    margin: 2px 0;
    padding: 0;
    list-style: none;
  }

  .legend li {
    display: flex;
    align-items: center;
    gap: 3px;
    white-space: nowrap;
  }

  .swatch {
    display: inline-block;
    width: 12px;
    height: 10px;
    border: 1px solid var(--fp-wall);
    border-radius: 2px;
  }
</style>
