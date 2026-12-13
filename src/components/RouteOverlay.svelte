<!--
  経路の線と、区間の始点・終点の印。FloorMap・CampusMap の overlay に置く。
  線の太さは拡大しても変わらないようにし、印と文字は図の大きさに合わせた unit で決める
-->
<script lang="ts">
  import { textWidthEm } from '../lib/floor-label.ts';
  import { toSvgPoints } from '../lib/geometry.ts';
  import type { Point } from '../lib/types.ts';

  interface Marker {
    at: Point;
    label: string;
    /** from = 出発地、to = 目的地、via = 階段や入口など途中の点 */
    kind: 'from' | 'to' | 'via';
    /**
     * 文字を置く向き(長さ 1)。省略時は上。部屋の扉の印では部屋の外へ向け、部屋番号に重ねない
     */
    direction?: Point;
  }

  interface Props {
    points: Point[];
    /** 印の大きさの基準(図の座標の単位) */
    unit: number;
    start?: Marker;
    end?: Marker;
  }

  let { points, unit, start, end }: Props = $props();

  const markers = $derived(
    [start, end]
      .filter((m): m is Marker => m !== undefined)
      .map((m) => {
        // 文字の中心を、印の円の外へ、文字の箱が円に触れない距離だけ離して置く
        const [dx, dy] = m.direction ?? [0, -1];
        const font = unit * 3;
        const halfWidth = (textWidthEm(m.label) * font) / 2;
        const halfHeight = font / 2;
        const gap = unit * 1.3 + unit * 0.5 + Math.abs(dx) * halfWidth + Math.abs(dy) * halfHeight;
        return { ...m, labelAt: [m.at[0] + dx * gap, m.at[1] + dy * gap] as Point, font };
      }),
  );
</script>

<g class="route" aria-hidden="true">
  {#if points.length > 1}
    <polyline class="casing" points={toSvgPoints(points)} />
    <polyline class="line" points={toSvgPoints(points)} />
  {/if}
  {#each markers as marker, i (i)}
    <circle class="marker {marker.kind}" cx={marker.at[0]} cy={marker.at[1]} r={unit * 1.3} />
    <text
      class="marker-label {marker.kind}"
      x={marker.labelAt[0]}
      y={marker.labelAt[1]}
      font-size={marker.font}
      stroke-width={unit * 0.8}
    >
      {marker.label}
    </text>
  {/each}
</g>

<style>
  .route {
    pointer-events: none;
  }

  polyline {
    fill: none;
    stroke-linecap: round;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }

  .casing {
    stroke: #fff;
    stroke-width: 9px;
  }

  .line {
    stroke: #1565c0;
    stroke-width: 5px;
  }

  .marker {
    stroke: #fff;
    stroke-width: 2px;
    vector-effect: non-scaling-stroke;
  }

  .marker.from {
    fill: #1e8c46;
  }

  .marker.to {
    fill: #d63031;
  }

  .marker.via {
    fill: #1565c0;
  }

  .marker-label {
    text-anchor: middle;
    dominant-baseline: central;
    font-weight: 700;
    paint-order: stroke;
    stroke: #fff;
    stroke-linejoin: round;
  }

  .marker-label.from {
    fill: #146b34;
  }

  .marker-label.to {
    fill: #b32021;
  }

  .marker-label.via {
    fill: #0d4a8f;
  }
</style>
