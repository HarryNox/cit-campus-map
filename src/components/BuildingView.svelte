<!-- 建物の画面。階のタブ、フロア図、選んだ部屋の情報を表示する -->
<script lang="ts">
  import { buildingDetails, sourceCaption, sourcesOf } from '../lib/data.ts';
  import { shownFloor } from '../lib/floors.ts';
  import { boundingBox } from '../lib/geometry.ts';
  import type { CampusBuilding, Room } from '../lib/types.ts';
  import FloorMap from './FloorMap.svelte';
  import type { FocusRequest } from './PanZoom.svelte';

  interface Props {
    building: CampusBuilding;
    floorId?: string;
    roomId?: string;
    /** 検索や URL で開いた部屋。その部屋を表示するときだけ寄せる(タップで選んだときは寄せない) */
    focusTarget: { room: string; seq: number } | null;
    onback: () => void;
    onfloor: (floorId: string) => void;
    onroom: (roomId: string | undefined) => void;
    /** 経路の出発地・目的地にする(部屋 ID か "b:建物ID") */
    onroutefrom: (endpoint: string) => void;
    onrouteto: (endpoint: string) => void;
  }

  let {
    building,
    floorId,
    roomId,
    focusTarget,
    onback,
    onfloor,
    onroom,
    onroutefrom,
    onrouteto,
  }: Props = $props();

  const detail = $derived(buildingDetails.get(building.id));
  const floorRef = $derived(shownFloor(building, detail, floorId));
  const floor = $derived(floorRef && detail?.floors.find((f) => f.id === floorRef.id));
  const room = $derived(floor?.rooms.find((r) => r.id === roomId));
  const focus: FocusRequest | null = $derived(
    room && focusTarget?.room === room.id
      ? { rect: boundingBox(room.polygon), seq: focusTarget.seq }
      : null,
  );
  const caption = $derived(detail ? sourcesOf(detail.sources).map(sourceCaption).join('、') : '');

  function selectRoom(r: Room) {
    onroom(r.id === roomId ? undefined : r.id);
  }
</script>

<section class="building" aria-labelledby="building-title">
  <div class="bar">
    <button type="button" class="back" onclick={onback}>← 全体図</button>
    <h2 id="building-title">{building.name}</h2>
    {#if building.description}<span class="desc">{building.description}</span>{/if}
  </div>

  {#if !detail}
    <div class="to-building">
      <button type="button" onclick={() => onrouteto(`b:${building.id}`)}>
        {building.name}の入口までの経路
      </button>
    </div>
  {/if}

  {#if building.floors.length === 0}
    <p class="empty">この建物の階の情報はまだありません。</p>
  {:else}
    <div class="tabs" role="tablist" aria-label="階">
      {#each building.floors as f (f.id)}
        <button
          type="button"
          role="tab"
          aria-selected={f.id === floorRef?.id}
          class:has-data={detail?.floors.some((d) => d.id === f.id)}
          onclick={() => onfloor(f.id)}
        >
          {f.label}
        </button>
      {/each}
    </div>

    <div class="map" role="tabpanel" aria-label={floorRef ? `${floorRef.label}の図` : ''}>
      {#if floor && floorRef}
        <FloorMap
          {floor}
          label={`${building.name} ${floorRef.label}の図`}
          selectedRoom={room?.id}
          {focus}
          onroom={selectRoom}
        />
      {:else}
        <p class="empty">
          {building.name}
          {floorRef?.label}の図はまだありません。<br />
          {detail ? '' : 'この建物の部屋のデータは準備中です。'}
        </p>
      {/if}
    </div>

    {#if room && floorRef}
      <div class="room-info" role="status">
        <div>
          {#if room.number}<strong class="number">{room.number}</strong>{/if}
          {#if room.name}<span class="name">{room.name}</span>{/if}
          <div class="where">{building.name} {floorRef.label}</div>
        </div>
        <div class="route-buttons">
          <button type="button" onclick={() => onroutefrom(room.id)}>ここから</button>
          <button type="button" class="primary" onclick={() => onrouteto(room.id)}>ここへ</button>
        </div>
        <button
          type="button"
          class="close"
          aria-label="選択を解除"
          onclick={() => onroom(undefined)}
        >
          ×
        </button>
      </div>
    {/if}
  {/if}

  {#if detail}
    <p class="note">
      図: {caption}をもとに作図 ・ 最終確認日 {detail.lastVerified}
    </p>
  {/if}
</section>

<style>
  .building {
    height: 100%;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
    padding: 6px 8px;
    background: #fff;
  }

  .back {
    flex: none;
    border: 1px solid #bbb;
    background: #fff;
    border-radius: 6px;
    padding: 6px 10px;
    font-size: 0.875rem;
    cursor: pointer;
  }

  h2 {
    flex: none;
    margin: 0;
    font-size: 1.125rem;
  }

  /* 狭い画面では建物名の下の行へ送り、途中で切らずに全文を出す */
  .desc {
    flex: 1 1 14em;
    min-width: 0;
    font-size: 0.8rem;
    color: #555;
  }

  .tabs {
    display: flex;
    gap: 4px;
    padding: 0 8px 6px;
    overflow-x: auto;
    background: #fff;
    border-bottom: 1px solid #ddd;
  }

  .tabs button {
    flex: none;
    min-width: 52px;
    padding: 8px 10px;
    border: 1px solid #ccc;
    border-radius: 6px;
    background: #f4f4f4;
    color: #777;
    font-size: 0.9rem;
    cursor: pointer;
  }

  .tabs button.has-data {
    background: #fff;
    color: #1d2433;
  }

  .tabs button[aria-selected='true'] {
    background: #1f5fa8;
    border-color: #1f5fa8;
    color: #fff;
    font-weight: 700;
  }

  .map {
    flex: 1;
    min-height: 0;
    position: relative;
  }

  .empty {
    margin: 0;
    padding: 32px 16px;
    text-align: center;
    color: #555;
    line-height: 1.7;
  }

  .room-info {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    background: #fff8ec;
    border-top: 2px solid #e67e00;
  }

  .number {
    font-size: 1.5rem;
    margin-right: 8px;
  }

  .name {
    font-size: 1rem;
  }

  .where {
    font-size: 0.85rem;
    color: #555;
  }

  .room-info > div:first-child {
    min-width: 0;
  }

  .route-buttons {
    margin-left: auto;
    display: flex;
    gap: 6px;
  }

  .route-buttons button {
    padding: 8px 10px;
    border: 1px solid #1f5fa8;
    border-radius: 8px;
    background: #fff;
    color: #1f5fa8;
    font-size: 0.875rem;
    white-space: nowrap;
    cursor: pointer;
  }

  .route-buttons .primary {
    background: #1f5fa8;
    color: #fff;
  }

  .to-building {
    padding: 0 8px 6px;
    background: #fff;
  }

  .to-building button {
    padding: 6px 12px;
    border: 1px solid #1f5fa8;
    border-radius: 6px;
    background: #fff;
    color: #1f5fa8;
    font-size: 0.875rem;
    cursor: pointer;
  }

  .close {
    flex: none;
    width: 40px;
    height: 40px;
    border: 1px solid #ccc;
    border-radius: 50%;
    background: #fff;
    font-size: 1.2rem;
    cursor: pointer;
  }

  .note {
    margin: 0;
    padding: 4px 8px;
    font-size: 0.7rem;
    color: #666;
    background: #fff;
    border-top: 1px solid #eee;
  }
</style>
