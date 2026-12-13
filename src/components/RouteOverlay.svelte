<!--
  経路の線と、区間の始点・終点の印。FloorMap・CampusMap の overlay に置く。
  線の太さは拡大しても変わらないようにし、印と文字は図の大きさに合わせた unit で決める
-->
<script lang="ts">
  import { toSvgPoints } from '../lib/geometry.ts';
  import type { Point } from '../lib/types.ts';

  interface Marker {
    at: Point;
    label: string;
    /** from = 出発地、to = 目的地、via = 階段や入口など途中の点 */
    kind: 'from' | 'to' | 'via';
  }

  interface Props {
    points: Point[];
    /** 印の大きさの基準(図の座標の単位) */
    unit: number;
    start?: Marker;
    end?: Marker;
    /** 部屋の中から扉までの点線 */
    leads?: [Point, Point][];
  }

  let { points, unit, start, end, leads = [] }: Props = $props();

  const markers = $derived([start, end].filter((m): m is Marker => m !== undefined));
</script>

<g class="route" aria-hidden="true">
  {#each leads as [a, b], i (i)}
    <line class="lead" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
  {/each}
  {#if points.length > 1}
    <polyline class="casing" points={toSvgPoints(points)} />
    <polyline class="line" points={toSvgPoints(points)} />
  {/if}
  {#each markers as marker, i (i)}
    <circle class="marker {marker.kind}" cx={marker.at[0]} cy={marker.at[1]} r={unit * 1.3} />
    <text
      class="marker-label {marker.kind}"
      x={marker.at[0]}
      y={marker.at[1] - unit * 2}
      font-size={unit * 3}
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

  polyline,
  line {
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

  .lead {
    stroke: #1565c0;
    stroke-width: 3px;
    stroke-dasharray: 4 4;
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
