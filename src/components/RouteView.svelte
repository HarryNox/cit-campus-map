<!--
  経路案内の画面。出発地・目的地・モードを指定すると、階ごとの図に経路を描き、手順を並べる。
  手順を押すと、その区間の図に切り替わる
-->
<script lang="ts" module>
  import type { RouteMode } from '../lib/graph.ts';

  export interface RouteState {
    from?: string;
    to?: string;
    mode: RouteMode;
  }
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { campus, findFloor, names, routeGraph } from '../lib/data.ts';
  import {
    describeEndpoint,
    describeRoute,
    explainElevatorFailure,
    type Leg,
  } from '../lib/directions.ts';
  import { boundingBox, representativePoint, type Rect } from '../lib/geometry.ts';
  import {
    estimateMinutes,
    findRoute,
    formatEndpoint,
    parseEndpoint,
    type Endpoint,
  } from '../lib/graph.ts';
  import { nearestEntrance, statusMessage, trackLocation } from '../lib/location.ts';
  import type { GraphNode, Point } from '../lib/types.ts';
  import CampusMap from './CampusMap.svelte';
  import FloorMap from './FloorMap.svelte';
  import type { FocusRequest } from './PanZoom.svelte';
  import PlacePicker from './PlacePicker.svelte';
  import RouteOverlay from './RouteOverlay.svelte';

  interface Props {
    from?: string;
    to?: string;
    mode: RouteMode;
    onchange: (next: RouteState) => void;
    /** 全体図に戻る(地図で部屋を選ぶときも使う) */
    onmap: () => void;
  }

  let { from, to, mode, onchange, onmap }: Props = $props();

  const fromEndpoint = $derived(parseEndpoint(from));
  const toEndpoint = $derived(parseEndpoint(to));
  const outcome = $derived(
    fromEndpoint && toEndpoint ? findRoute(routeGraph, fromEndpoint, toEndpoint, mode) : undefined,
  );
  const directions = $derived(
    outcome?.ok && fromEndpoint && toEndpoint
      ? describeRoute(routeGraph, outcome.path, fromEndpoint, toEndpoint, names)
      : undefined,
  );

  let legIndex = $state(0);
  let focusSeq = $state(1);
  // 経路が変わったら最初の区間から見せる
  $effect(() => {
    void directions;
    untrack(() => {
      legIndex = 0;
      focusSeq++;
    });
  });

  // 経路が出ているときは入力欄を畳んで地図を広く見せる
  let editing = $state(false);
  let shareMessage = $state('');

  const leg: Leg | undefined = $derived(directions?.legs[legIndex]);

  function update(next: Partial<RouteState>) {
    shareMessage = '';
    onchange({ from, to, mode, ...next });
  }

  // 「現在地から」: 位置を 1 回だけ取得し、最も近い建物の入口を出発地にする
  let locating = $state(false);
  let hereMessage = $state('');
  let stopLocating: (() => void) | undefined;
  $effect(() => () => stopLocating?.());

  function fromHere() {
    stopLocating?.();
    locating = true;
    stopLocating = trackLocation({
      geolocation: 'geolocation' in navigator ? navigator.geolocation : undefined,
      secure: window.isSecureContext,
      campus,
      once: true,
      onstatus: (status) => {
        if (status.kind === 'waiting') {
          hereMessage = statusMessage(status);
          return;
        }
        locating = false;
        const entrance =
          status.kind === 'ok' ? nearestEntrance(routeGraph, status.point) : undefined;
        if (entrance) {
          hereMessage = '';
          update({ from: formatEndpoint({ kind: 'here', node: entrance.node.id }) });
        } else {
          hereMessage =
            status.kind === 'ok'
              ? '近くに建物の入口が見つかりませんでした。'
              : statusMessage(status);
        }
      },
    });
  }

  function showLeg(index: number) {
    legIndex = index;
    focusSeq++;
  }

  function endpointText(endpoint: Endpoint | undefined): string {
    return endpoint ? describeEndpoint(endpoint, names).title : '未指定';
  }

  function nodeLabel(node: GraphNode): string {
    if (node.kind === 'door' && node.room) return names.room(node.room)?.label ?? node.room;
    if (node.kind === 'entrance') {
      const building = node.building ? names.building(node.building) + ' ' : '';
      return building + (node.name ?? '入口');
    }
    if (node.kind === 'stairs') return node.name ?? '階段';
    if (node.kind === 'elevator') return node.name ?? 'エレベーター';
    return node.name ?? '';
  }

  /** 扉から部屋の外へ向かう向き(長さ 1)。部屋の代表点から扉への向き */
  function awayFromRoom(door: GraphNode, building: string, floor: string): Point | undefined {
    const room = findFloor(building, floor)?.rooms.find((r) => r.id === door.room);
    if (!room) return undefined;
    const [cx, cy] = room.point ?? representativePoint(room.polygon);
    const length = Math.hypot(door.x - cx, door.y - cy);
    return length > 0 ? [(door.x - cx) / length, (door.y - cy) / length] : undefined;
  }

  function expand(rect: Rect, margin: number): Rect {
    return {
      x: rect.x - margin,
      y: rect.y - margin,
      width: rect.width + margin * 2,
      height: rect.height + margin * 2,
    };
  }

  /** 区間の図に描くもの */
  const view = $derived.by(() => {
    if (!leg || !directions) return undefined;
    const isFirst = legIndex === 0;
    const isLast = legIndex === directions.legs.length - 1;
    const first = leg.nodes[0];
    const last = leg.nodes[leg.nodes.length - 1];
    if (leg.kind === 'outdoor') {
      const points = leg.nodes.map((n): Point =>
        n.floor === undefined ? [n.x, n.y] : (n.campus ?? [n.x, n.y]),
      );
      const marks: Partial<Record<string, 'from' | 'to'>> = {};
      if (first.building) marks[first.building] = 'from';
      if (last.building) marks[last.building] = 'to';
      return {
        kind: 'outdoor' as const,
        points,
        marks,
        start: { at: points[0], label: nodeLabel(first), kind: isFirst ? 'from' : 'via' } as const,
        end: {
          at: points[points.length - 1],
          label: nodeLabel(last),
          kind: isLast ? 'to' : 'via',
        } as const,
        focus: { rect: expand(boundingBox(points), 10), seq: focusSeq } satisfies FocusRequest,
      };
    }
    const floor = findFloor(leg.building, leg.floor);
    const points = leg.nodes.map((n) => [n.x, n.y] as Point);
    const marks: Partial<Record<string, 'from' | 'to'>> = {};
    // 出発・到着の部屋は部屋ごと色を付け、印は扉に置いて文字を部屋の外へ向ける(部屋番号に重ねない)
    let startDirection: Point | undefined;
    let endDirection: Point | undefined;
    if (isFirst && first.kind === 'door' && first.room) {
      marks[first.room] = 'from';
      startDirection = awayFromRoom(first, leg.building, leg.floor);
    }
    if (isLast && last.kind === 'door' && last.room) {
      marks[last.room] = 'to';
      endDirection = awayFromRoom(last, leg.building, leg.floor);
    }
    const unit = floor ? Math.max(floor.width, floor.height) / 100 : 10;
    return {
      kind: 'floor' as const,
      floor,
      unit,
      points,
      marks,
      start: {
        at: points[0],
        label: isFirst ? '出発' : nodeLabel(first),
        kind: isFirst ? 'from' : 'via',
        direction: startDirection,
      } as const,
      end: {
        at: points[points.length - 1],
        label: isLast ? '到着' : nodeLabel(last),
        kind: isLast ? 'to' : 'via',
        direction: endDirection,
      } as const,
      focus: { rect: expand(boundingBox(points), unit * 4), seq: focusSeq } satisfies FocusRequest,
    };
  });

  function legTitle(l: Leg): string {
    return l.kind === 'outdoor'
      ? '屋外'
      : `${names.building(l.building)} ${names.floor(l.building, l.floor)}`;
  }

  const failure = $derived.by(() => {
    if (!outcome || outcome.ok) return undefined;
    switch (outcome.reason) {
      case 'same':
        return { title: '出発地と目的地が同じです。', reasons: [] };
      case 'no-data': {
        const reasons = outcome.which.map((which) => {
          const endpoint = which === 'from' ? fromEndpoint! : toEndpoint!;
          const shown = describeEndpoint(endpoint, names);
          const role = which === 'from' ? '出発地' : '目的地';
          return shown.known
            ? `${role}「${shown.title}」の経路データはまだありません。`
            : `${role}「${shown.title}」が見つかりません。`;
        });
        return { title: '経路を調べられません。', reasons };
      }
      case 'elevator':
        return {
          title: 'エレベーターだけでは行けない経路です。',
          reasons: explainElevatorFailure(routeGraph, outcome.stairsPath, names),
          stairs: true,
        };
      default:
        return {
          title: '通行できる経路が見つかりませんでした。',
          reasons: ['通行止めの区間があるか、経路データがつながっていません。'],
        };
    }
  });

  async function share() {
    const url = location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: document.title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      shareMessage = 'この経路のリンクをコピーしました';
    } catch (e) {
      // 共有の取り消しは何もしない
      if ((e as Error).name !== 'AbortError') shareMessage = `リンク: ${url}`;
    }
  }
</script>

<section class="route-view" aria-labelledby="route-title">
  <div class="bar">
    <button type="button" class="back" onclick={onmap}>← 地図</button>
    {#if directions && !editing}
      <!-- 経路が出ているときは見出しの代わりに出発地と目的地を出し、地図を広く見せる -->
      <h2 id="route-title" class="visually-hidden">経路</h2>
      <button
        type="button"
        class="ends"
        onclick={() => (editing = true)}
        aria-label="出発地と目的地を変える"
      >
        <span class="end">{endpointText(fromEndpoint)}</span>
        <span aria-hidden="true">→</span>
        <span class="end">{endpointText(toEndpoint)}</span>
        <span class="edit">変更</span>
      </button>
    {:else}
      <h2 id="route-title">経路</h2>
    {/if}
  </div>

  {#if !directions || editing}
    <div class="form">
      <PlacePicker label="出発" value={from} onchange={(v) => update({ from: v })} />
      <PlacePicker label="到着" value={to} onchange={(v) => update({ to: v })} />
      <div class="form-actions">
        <button type="button" class="here-button" onclick={fromHere} disabled={locating}>
          現在地から
        </button>
        <button
          type="button"
          class="swap"
          onclick={() => update({ from: to, to: from })}
          disabled={!from && !to}
        >
          ⇅ 入れ替え
        </button>
        {#if directions}
          <button type="button" class="done" onclick={() => (editing = false)}>閉じる</button>
        {/if}
      </div>
      {#if hereMessage}<p class="here-message" role="status">{hereMessage}</p>{/if}
    </div>
  {/if}

  <div class="modes" role="radiogroup" aria-label="移動の方法">
    <button
      type="button"
      role="radio"
      aria-checked={mode === 'stairs'}
      onclick={() => update({ mode: 'stairs' })}
    >
      階段
    </button>
    <button
      type="button"
      role="radio"
      aria-checked={mode === 'elevator'}
      onclick={() => update({ mode: 'elevator' })}
    >
      エレベーター
    </button>
  </div>

  {#if !fromEndpoint || !toEndpoint}
    <div class="guide">
      <p>
        {#if !fromEndpoint && !toEndpoint}出発地と目的地{:else if !fromEndpoint}出発地{:else}目的地{/if}を指定してください。
      </p>
      <p class="hint">
        部屋番号・室名・建物名で探すほか、建物の図で部屋をタップして「ここから」「ここへ」を押しても指定できます。
      </p>
      <button type="button" class="link" onclick={onmap}>地図から選ぶ</button>
    </div>
  {:else if failure}
    <div class="failure" role="alert">
      <p class="failure-title">{failure.title}</p>
      {#each failure.reasons as reason, i (i)}
        <p>{reason}</p>
      {/each}
      {#if failure.stairs}
        <button type="button" class="link" onclick={() => update({ mode: 'stairs' })}>
          階段を使う経路を見る
        </button>
      {/if}
    </div>
  {:else if directions && leg && view}
    <div class="result-head">
      <span class="total" data-testid="route-total">
        約 {Math.max(5, Math.round(directions.distance / 5) * 5)} m・約 {estimateMinutes(
          directions.cost,
        )} 分
      </span>
      <button type="button" class="share" onclick={share}>共有</button>
    </div>
    {#if shareMessage}<p class="share-message" role="status">{shareMessage}</p>{/if}
    <p class="summary" data-testid="route-summary">{directions.summary}</p>
    {#if fromEndpoint?.kind === 'here'}
      <p class="here-note" data-testid="here-note">
        出発地は、現在地に最も近い建物の入口（推定）です。現在地から入口までの道は表示していません。
      </p>
    {/if}

    <div class="leg-bar">
      <button
        type="button"
        aria-label="前の区間"
        disabled={legIndex === 0}
        onclick={() => showLeg(legIndex - 1)}
      >
        ‹
      </button>
      <span class="leg-title" data-testid="leg-title">
        {legTitle(leg)}<small>（{legIndex + 1}/{directions.legs.length}）</small>
      </span>
      <button
        type="button"
        aria-label="次の区間"
        disabled={legIndex === directions.legs.length - 1}
        onclick={() => showLeg(legIndex + 1)}
      >
        ›
      </button>
    </div>

    <div class="map">
      {#if view.kind === 'outdoor'}
        <CampusMap marks={view.marks} focus={view.focus}>
          {#snippet overlay()}
            <RouteOverlay points={view.points} unit={2.5} start={view.start} end={view.end} />
          {/snippet}
        </CampusMap>
      {:else if view.floor}
        <FloorMap
          floor={view.floor}
          label={`${legTitle(leg)}の経路`}
          marks={view.marks}
          focus={view.focus}
          legendOpen={false}
        >
          {#snippet overlay()}
            <RouteOverlay points={view.points} unit={view.unit} start={view.start} end={view.end} />
          {/snippet}
        </FloorMap>
      {/if}
    </div>

    <ol class="steps" aria-label="手順">
      {#each directions.steps as step, i (i)}
        <li>
          <button
            type="button"
            class:active={step.leg === legIndex}
            aria-current={step.leg === legIndex ? 'step' : undefined}
            onclick={() => showLeg(step.leg)}
          >
            <span class="step-title">{step.title}</span>
            <span class="step-text">{step.text}</span>
          </button>
        </li>
      {/each}
    </ol>
  {/if}
</section>

<style>
  .route-view {
    height: 100%;
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: #fff;
  }

  .bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px 0;
  }

  .back {
    border: 1px solid #bbb;
    background: #fff;
    border-radius: 6px;
    padding: 6px 10px;
    font-size: 0.875rem;
    cursor: pointer;
  }

  h2 {
    margin: 0;
    font-size: 1.125rem;
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 6px 8px 0;
  }

  .form-actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }

  .form-actions button {
    padding: 4px 10px;
    font-size: 0.8rem;
    border: 1px solid #bbb;
    border-radius: 6px;
    background: #fff;
    cursor: pointer;
  }

  .form-actions .here-button {
    margin-right: auto;
    border-color: #1f5fa8;
    color: #1f5fa8;
    font-weight: 700;
  }

  .here-message {
    margin: 0;
    padding: 6px 8px;
    border-radius: 6px;
    background: #fff8e1;
    font-size: 0.8rem;
    line-height: 1.5;
  }

  .here-note {
    margin: 0 10px 4px;
    padding: 4px 8px;
    border-left: 3px solid #1e8c46;
    background: #eef8f1;
    font-size: 0.75rem;
    line-height: 1.5;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .ends {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 10px;
    border: 1px solid #9db7d6;
    border-radius: 8px;
    background: #eef4fb;
    font-size: 0.95rem;
    font-weight: 700;
    text-align: left;
    cursor: pointer;
  }

  .ends .end {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ends .edit {
    flex: none;
    margin-left: auto;
    font-size: 0.75rem;
    font-weight: 400;
    color: #1f5fa8;
    text-decoration: underline;
  }

  .modes {
    display: flex;
    margin: 6px 8px 0;
    border: 1px solid #1f5fa8;
    border-radius: 8px;
    overflow: hidden;
  }

  .modes button {
    flex: 1;
    padding: 7px 0;
    border: none;
    background: #fff;
    color: #1f5fa8;
    font-size: 0.9rem;
    cursor: pointer;
  }

  .modes button + button {
    border-left: 1px solid #1f5fa8;
  }

  .modes button[aria-checked='true'] {
    background: #1f5fa8;
    color: #fff;
    font-weight: 700;
  }

  .guide,
  .failure {
    margin: 8px;
    padding: 10px 12px;
    border-radius: 8px;
    font-size: 0.9rem;
    line-height: 1.6;
  }

  .guide {
    background: #f3f6fa;
  }

  .guide p,
  .failure p {
    margin: 0 0 4px;
  }

  .hint {
    color: #555;
    font-size: 0.8rem;
  }

  .failure {
    background: #fff3cd;
    border: 1px solid #e0c060;
  }

  .failure-title {
    font-weight: 700;
  }

  .link {
    margin-top: 4px;
    padding: 6px 12px;
    border: 1px solid #1f5fa8;
    border-radius: 6px;
    background: #fff;
    color: #1f5fa8;
    font-size: 0.875rem;
    cursor: pointer;
  }

  .result-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 10px 0;
  }

  .total {
    font-weight: 700;
  }

  .share {
    padding: 4px 12px;
    border: 1px solid #1f5fa8;
    border-radius: 6px;
    background: #fff;
    color: #1f5fa8;
    cursor: pointer;
  }

  .share-message {
    margin: 2px 10px 0;
    font-size: 0.75rem;
    color: #146b34;
    word-break: break-all;
  }

  .summary {
    margin: 2px 10px 4px;
    font-size: 0.8rem;
    color: #333;
    line-height: 1.5;
  }

  .leg-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 2px 8px;
    border-top: 1px solid #ddd;
    background: #f7f9fc;
  }

  .leg-bar button {
    width: 36px;
    height: 32px;
    border: 1px solid #bbb;
    border-radius: 6px;
    background: #fff;
    font-size: 1.1rem;
    cursor: pointer;
  }

  .leg-bar button:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .leg-title {
    font-weight: 700;
    font-size: 0.95rem;
  }

  .leg-title small {
    font-weight: 400;
    color: #555;
  }

  .map {
    flex: 1;
    min-height: 180px;
    position: relative;
  }

  .map > :global(.campus) {
    height: 100%;
  }

  .steps {
    flex: none;
    max-height: 28%;
    overflow-y: auto;
    margin: 0;
    padding: 0;
    list-style: none;
    counter-reset: step;
    border-top: 1px solid #ddd;
  }

  .steps li {
    counter-increment: step;
  }

  .steps li + li {
    border-top: 1px solid #eee;
  }

  .steps button {
    display: grid;
    grid-template-columns: 1.6em 1fr;
    column-gap: 6px;
    width: 100%;
    padding: 7px 10px;
    border: none;
    background: #fff;
    text-align: left;
    font-size: 0.875rem;
    cursor: pointer;
  }

  .steps button::before {
    content: counter(step);
    grid-row: span 2;
    align-self: center;
    width: 1.5em;
    height: 1.5em;
    border-radius: 50%;
    background: #dde6f2;
    color: #1f3f66;
    font-size: 0.8rem;
    line-height: 1.5em;
    text-align: center;
  }

  .steps button.active {
    background: #eef4fb;
  }

  .steps button.active::before {
    background: #1565c0;
    color: #fff;
  }

  .step-title {
    font-size: 0.75rem;
    color: #555;
  }

  .step-text {
    line-height: 1.45;
  }
</style>
