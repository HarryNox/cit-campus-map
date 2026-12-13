<script lang="ts">
  import About from './components/About.svelte';
  import BuildingView from './components/BuildingView.svelte';
  import CampusMap from './components/CampusMap.svelte';
  import RouteView, { type RouteState } from './components/RouteView.svelte';
  import SearchBox from './components/SearchBox.svelte';
  import UpdateNotice from './components/UpdateNotice.svelte';
  import { buildingDetails, campus, findBuilding, names } from './lib/data.ts';
  import { describeEndpoint } from './lib/directions.ts';
  import { shownFloor } from './lib/floors.ts';
  import { parseEndpoint } from './lib/graph.ts';
  import { formatRoute, parseRoute, type Route } from './lib/route.ts';
  import type { RoomEntry } from './lib/search.ts';
  import type { CampusBuilding } from './lib/types.ts';
  import { pageTitle, SITE_TITLE } from './lib/site';

  const initialRoute = parseRoute(location.hash);
  let route: Route = $state(initialRoute);
  // 検索や URL で開いた部屋へ寄せる。seq は同じ部屋をもう一度検索したときにも寄せ直すため
  let focusTarget: { room: string; seq: number } | null = $state(
    initialRoute.view === 'building' && initialRoute.room
      ? { room: initialRoute.room, seq: 1 }
      : null,
  );
  let showAbout = $state(false);
  // 経路の条件。経路の画面から地図に戻って部屋を選ぶあいだも覚えておく
  let routeDraft: RouteState = $state(
    initialRoute.view === 'route'
      ? { from: initialRoute.from, to: initialRoute.to, mode: initialRoute.mode }
      : { mode: 'stairs' },
  );
  $effect(() => {
    if (route.view === 'route') routeDraft = { from: route.from, to: route.to, mode: route.mode };
  });

  // 共有したときの題名や履歴に出るよう、画面ごとにタイトルを変える
  $effect(() => {
    document.title = pageTitle(route, names);
  });

  const building = $derived(route.view === 'building' ? findBuilding(route.building) : undefined);
  const missingBuilding = $derived(route.view === 'building' && !building);
  // 全体図に戻ったとき、直前に見ていた建物を強調する
  let lastBuilding: string | undefined = $state();
  $effect(() => {
    if (building) lastBuilding = building.id;
  });

  $effect(() => {
    // 「戻る」「進む」や URL の直接の書き換えに追従する
    const sync = () => (route = parseRoute(location.hash));
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  });

  /** 建物を開くなど画面が大きく変わるときは履歴に積み、階や部屋の切替は置き換える */
  function navigate(next: Route, { push = false, focus = false } = {}) {
    if (focus && next.view === 'building' && next.room) {
      focusTarget = { room: next.room, seq: (focusTarget?.seq ?? 0) + 1 };
    }
    route = next;
    const hash = formatRoute(next);
    if (push) history.pushState(null, '', hash);
    else history.replaceState(history.state, '', hash);
  }

  function openBuilding(b: CampusBuilding, floorId?: string) {
    navigate({ view: 'building', building: b.id, floor: floorId }, { push: true });
  }

  function openRoom(entry: RoomEntry) {
    navigate(
      { view: 'building', building: entry.building.id, floor: entry.floorId, room: entry.room.id },
      { push: true, focus: true },
    );
  }

  /** 経路の画面を開く。ほかの画面からは履歴に積み、経路の画面の中の変更は置き換える */
  function openRoute(next: Partial<RouteState>) {
    const state = { ...routeDraft, ...next };
    routeDraft = state;
    navigate({ view: 'route', ...state }, { push: route.view !== 'route' });
  }

  function draftLabel(value: string | undefined): string {
    const endpoint = parseEndpoint(value);
    return endpoint ? describeEndpoint(endpoint, names).title : '未指定';
  }

  function back() {
    // 履歴を戻ると、建物の中で検索したあとは前の建物に戻ってしまうため、全体図へ進む
    navigate({ view: 'campus' }, { push: true });
  }
</script>

<div class="app">
  <header>
    <div class="title-row">
      <h1>{SITE_TITLE}<span class="unofficial">非公式</span></h1>
      {#if route.view !== 'route'}
        <button type="button" class="route-button" onclick={() => openRoute({})}>経路</button>
      {/if}
    </div>
    <SearchBox onopenroom={openRoom} onopenbuilding={openBuilding} />
  </header>

  <UpdateNotice />

  {#if route.view !== 'route' && (routeDraft.from || routeDraft.to)}
    <div class="draft" role="status">
      <span class="draft-text">
        経路: {draftLabel(routeDraft.from)} → {draftLabel(routeDraft.to)}
      </span>
      <button type="button" onclick={() => openRoute({})}>経路へ</button>
      <button
        type="button"
        class="draft-clear"
        aria-label="経路の指定を消す"
        onclick={() => (routeDraft = { mode: routeDraft.mode })}
      >
        ×
      </button>
    </div>
  {/if}

  <main>
    {#if route.view === 'route'}
      <RouteView
        from={route.from}
        to={route.to}
        mode={route.mode}
        onchange={(next) => openRoute(next)}
        onmap={() => navigate({ view: 'campus' }, { push: true })}
      />
    {:else if route.view === 'building' && building}
      <BuildingView
        {building}
        floorId={route.floor}
        roomId={route.room}
        {focusTarget}
        onback={back}
        onfloor={(floor) => navigate({ view: 'building', building: building.id, floor })}
        onroom={(room) =>
          navigate({
            view: 'building',
            building: building.id,
            floor:
              route.view === 'building'
                ? shownFloor(building, buildingDetails.get(building.id), route.floor)?.id
                : undefined,
            room,
          })}
        onroutefrom={(endpoint) => openRoute({ from: endpoint })}
        onrouteto={(endpoint) => openRoute({ to: endpoint })}
      />
    {:else}
      {#if missingBuilding}
        <p class="notice" role="alert">
          指定された建物が見つかりません。全体図から選んでください。
        </p>
      {/if}
      <CampusMap
        selected={lastBuilding}
        onselect={(b) => openBuilding(b)}
        onroutefromhere={(from) => openRoute({ from })}
      />
    {/if}
  </main>

  <footer>
    <span>データ最終確認日 {campus.lastVerified}</span>
    <button type="button" onclick={() => (showAbout = true)}>出典・このサイトについて</button>
  </footer>
</div>

{#if showAbout}
  <About onclose={() => (showAbout = false)} />
{/if}

<style>
  :global(html, body) {
    margin: 0;
    height: 100%;
  }

  :global(body) {
    font-family:
      system-ui,
      -apple-system,
      'Hiragino Sans',
      'Noto Sans JP',
      sans-serif;
    color: #1d2433;
    background: #fff;
    -webkit-text-size-adjust: 100%;
  }

  :global(#app) {
    height: 100%;
  }

  .app {
    height: 100dvh;
    display: flex;
    flex-direction: column;
    max-width: 960px;
    margin: 0 auto;
  }

  header {
    padding: 8px 10px;
    background: #f3f6fa;
    border-bottom: 1px solid #d5dbe3;
  }

  .title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin: 0 0 6px;
  }

  .route-button {
    flex: none;
    padding: 4px 12px;
    border: 1px solid #1f5fa8;
    border-radius: 999px;
    background: #fff;
    color: #1f5fa8;
    font-size: 0.85rem;
    font-weight: 700;
    cursor: pointer;
  }

  .draft {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    background: #e8f1fb;
    border-bottom: 1px solid #c5d6ea;
    font-size: 0.8rem;
  }

  .draft-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .draft button {
    flex: none;
    padding: 4px 10px;
    border: 1px solid #1f5fa8;
    border-radius: 6px;
    background: #fff;
    color: #1f5fa8;
    cursor: pointer;
  }

  .draft .draft-clear {
    border-color: #bbb;
    color: #444;
  }

  h1 {
    margin: 0;
    font-size: 1rem;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .unofficial {
    font-size: 0.65rem;
    font-weight: 400;
    padding: 1px 6px;
    border: 1px solid #999;
    border-radius: 999px;
    color: #555;
  }

  main {
    flex: 1;
    min-height: 0;
    position: relative;
  }

  .notice {
    margin: 0;
    padding: 6px 10px;
    background: #fff3cd;
    font-size: 0.85rem;
  }

  footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    padding: 4px 10px;
    font-size: 0.75rem;
    color: #555;
    border-top: 1px solid #d5dbe3;
    background: #f3f6fa;
  }

  footer button {
    border: none;
    background: none;
    color: #1f5fa8;
    text-decoration: underline;
    font-size: 0.75rem;
    padding: 6px 0;
    cursor: pointer;
  }
</style>
