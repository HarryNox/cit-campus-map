<script lang="ts">
  import About from './components/About.svelte';
  import BuildingView from './components/BuildingView.svelte';
  import CampusMap from './components/CampusMap.svelte';
  import SearchBox from './components/SearchBox.svelte';
  import { campus, findBuilding } from './lib/data.ts';
  import { formatRoute, parseRoute, type Route } from './lib/route.ts';
  import type { RoomEntry } from './lib/search.ts';
  import type { CampusBuilding } from './lib/types.ts';
  import { SITE_TITLE } from './lib/site';

  const initialRoute = parseRoute(location.hash);
  let route: Route = $state(initialRoute);
  // 検索や URL で開いた部屋へ寄せる。seq は同じ部屋をもう一度検索したときにも寄せ直すため
  let focusTarget: { room: string; seq: number } | null = $state(
    initialRoute.view === 'building' && initialRoute.room
      ? { room: initialRoute.room, seq: 1 }
      : null,
  );
  let showAbout = $state(false);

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

  function back() {
    // 履歴を戻ると、建物の中で検索したあとは前の建物に戻ってしまうため、全体図へ進む
    navigate({ view: 'campus' }, { push: true });
  }
</script>

<div class="app">
  <header>
    <h1>{SITE_TITLE}<span class="unofficial">非公式</span></h1>
    <SearchBox onopenroom={openRoom} onopenbuilding={openBuilding} />
  </header>

  <main>
    {#if route.view === 'building' && building}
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
            floor: route.view === 'building' ? (route.floor ?? building.floors[0]?.id) : undefined,
            room,
          })}
      />
    {:else}
      {#if missingBuilding}
        <p class="notice" role="alert">
          指定された建物が見つかりません。全体図から選んでください。
        </p>
      {/if}
      <CampusMap selected={lastBuilding} onselect={(b) => openBuilding(b)} />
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

  h1 {
    margin: 0 0 6px;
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
