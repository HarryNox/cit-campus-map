<!-- 1 つの階の図。背景の間取り画像に部屋の領域を重ね、タップで部屋を選ぶ。経路を重ねることもできる -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { assetUrl } from '../lib/data.ts';
  import { toSvgPoints } from '../lib/geometry.ts';
  import type { Floor, Room } from '../lib/types.ts';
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
  }

  let { floor, label, selectedRoom, focus = null, onroom, marks = {}, overlay }: Props = $props();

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

<PanZoom width={floor.image.width} height={floor.image.height} {label} {focus}>
  <image
    href={assetUrl(floor.image.src)}
    width={floor.image.width}
    height={floor.image.height}
    aria-hidden="true"
  />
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

<style>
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
</style>
