<!--
  1 つの階の図を図形で描く(操作は受けない)。FloorMap とデータ作成ツールで使う。
  描く順: 図形(shapes の順。外形・廊下・階段など) → 部屋 → 文字。
  色は CSS 変数で決め、OS のダークモードでは暗い配色にする
-->
<script lang="ts" module>
  import type { FloorShapeKind, RoomKind } from '../lib/types.ts';

  /** 凡例の項目。部屋の種類と図形の種類 */
  export type LegendKey = `room-${RoomKind}` | `shape-${FloorShapeKind}`;

  export const LEGEND_LABELS: Record<LegendKey, string> = {
    'room-room': '教室など',
    'room-toilet': 'トイレ',
    'room-common': 'ラウンジ等',
    'shape-outline': '廊下',
    'shape-corridor': '廊下',
    'shape-stairs': '階段',
    'shape-elevator': 'EV',
    'shape-toilet': 'トイレ',
    'shape-void': '吹き抜け',
    'shape-outdoor': '屋外',
    'shape-other': 'その他',
  };
</script>

<script lang="ts">
  import { layoutLabel, roomMapLabel, shapeLabel, type LabelLayout } from '../lib/floor-label.ts';
  import { boundingBox, toSvgPoints } from '../lib/geometry.ts';
  import './floor-palette.css';
  import type { Floor, FloorShape } from '../lib/types.ts';

  interface Props {
    floor: Floor;
  }

  let { floor }: Props = $props();

  const uid = $props.id();

  /** 部屋の文字の大きさの上限(図の座標)。図の大きさに合わせる */
  const roomFont = $derived(Math.max(floor.width, floor.height) / 38);
  const shapeFont = $derived(roomFont * 0.75);

  /** 階段の踏面の線は、形の長い方向(上り下りの向き)に直交させる */
  function treadPattern(shape: FloorShape): string {
    const box = boundingBox(shape.polygon);
    return `url(#${uid}-tread-${box.width >= box.height ? 'v' : 'h'})`;
  }

  interface Label {
    key: string;
    layout: LabelLayout;
    cls: string;
  }

  const labels: Label[] = $derived.by(() => {
    const result: Label[] = [];
    (floor.shapes ?? []).forEach((shape, i) => {
      const text = shapeLabel(shape);
      const layout = text ? layoutLabel(text, shape.polygon, { maxFont: shapeFont }) : undefined;
      if (layout) result.push({ key: `s${i}`, layout, cls: `shape-label is-${shape.kind}` });
    });
    for (const room of floor.rooms) {
      const layout = layoutLabel(roomMapLabel(room), room.polygon, { maxFont: roomFont });
      if (layout) {
        result.push({ key: `r-${room.id}`, layout, cls: `room-label is-${room.kind ?? 'room'}` });
      }
    }
    return result;
  });
</script>

<g class="plan" aria-hidden="true">
  <defs>
    <pattern id="{uid}-tread-v" patternUnits="userSpaceOnUse" width="9" height="9">
      <line x1="4.5" y1="0" x2="4.5" y2="9" class="tread" />
    </pattern>
    <pattern id="{uid}-tread-h" patternUnits="userSpaceOnUse" width="9" height="9">
      <line x1="0" y1="4.5" x2="9" y2="4.5" class="tread" />
    </pattern>
  </defs>

  {#each floor.shapes ?? [] as shape, i (i)}
    <polygon class="shape {shape.kind}" points={toSvgPoints(shape.polygon)} />
    {#if shape.kind === 'stairs'}
      <polygon class="tread-fill" points={toSvgPoints(shape.polygon)} fill={treadPattern(shape)} />
    {/if}
    {#if shape.kind === 'void' && shape.polygon.length === 4}
      {@const [a, b, c, d] = shape.polygon}
      <path class="void-cross" d="M{a[0]},{a[1]}L{c[0]},{c[1]}M{b[0]},{b[1]}L{d[0]},{d[1]}" />
    {/if}
  {/each}

  {#each floor.rooms as room (room.id)}
    <polygon class="room {room.kind ?? 'room'}" points={toSvgPoints(room.polygon)} />
  {/each}

  {#each labels as label (label.key)}
    <text class={label.cls} font-size={label.layout.fontSize}>
      {#each label.layout.lines as line, i (i)}
        <tspan x={line.x} y={line.y}>{line.text}</tspan>
      {/each}
    </text>
  {/each}
</g>

<style>
  .plan {
    pointer-events: none;
  }

  .shape,
  .room {
    stroke: var(--fp-wall);
    stroke-width: 3;
    stroke-linejoin: round;
  }

  .shape.outline {
    fill: var(--fp-corridor);
    stroke-width: 4;
  }

  .shape.corridor {
    fill: var(--fp-corridor);
    stroke: none;
  }

  .shape.stairs {
    fill: var(--fp-stairs);
  }

  .shape.elevator {
    fill: var(--fp-elevator);
  }

  .shape.toilet {
    fill: var(--fp-toilet);
  }

  .shape.void {
    fill: var(--fp-void);
    stroke-dasharray: 8 5;
  }

  .shape.outdoor {
    fill: var(--fp-outdoor);
  }

  .shape.other {
    fill: var(--fp-other);
  }

  .tread-fill {
    stroke: none;
  }

  .tread {
    stroke: var(--fp-stairs-line);
    stroke-width: 1.5;
  }

  .void-cross {
    fill: none;
    stroke: var(--fp-void-line);
    stroke-width: 1.5;
  }

  .room.room {
    fill: var(--fp-room);
  }

  .room.toilet {
    fill: var(--fp-toilet);
  }

  .room.common {
    fill: var(--fp-common);
  }

  text {
    text-anchor: middle;
    dominant-baseline: central;
    font-family: system-ui, sans-serif;
  }

  .room-label {
    font-weight: 700;
    fill: var(--fp-room-text);
  }

  .room-label.is-toilet {
    fill: var(--fp-toilet-text);
  }

  .room-label.is-common {
    fill: var(--fp-common-text);
    font-weight: 600;
  }

  /* 図形の文字は階段の線や吹き抜けの × の上に置くため、縁取りを付ける(部屋の文字は無地の上なので付けない) */
  .shape-label {
    font-weight: 600;
    fill: var(--fp-other-text);
    paint-order: stroke;
    stroke: var(--fp-halo);
    stroke-width: 0.15em;
    stroke-linejoin: round;
  }

  .shape-label.is-stairs {
    fill: var(--fp-stairs-text);
  }

  .shape-label.is-elevator {
    fill: var(--fp-elevator-text);
  }

  .shape-label.is-toilet {
    fill: var(--fp-toilet-text);
  }

  .shape-label.is-void {
    fill: var(--fp-void-text);
  }

  .shape-label.is-outdoor {
    fill: var(--fp-outdoor-text);
  }
</style>
