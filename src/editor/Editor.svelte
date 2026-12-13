<!--
  データ作成ツール(開発者用。npm run dev で /editor.html を開く。本番のビルドには含めない)。
  背景画像の上をクリックして部屋の多角形を置き、番号・室名を入れて、建物データの JSON を出力する。
-->
<script lang="ts">
  import PanZoom from '../components/PanZoom.svelte';
  import { assetUrl, buildingDetails, campus } from '../lib/data.ts';
  import { representativePoint, toSvgPoints } from '../lib/geometry.ts';
  import { formatDataJson } from '../lib/json-format.ts';
  import type { BuildingDetail, Floor, Point } from '../lib/types.ts';
  import { validateData } from '../lib/validate.ts';
  import {
    addVertex,
    buildRoom,
    emptyBuildingDetail,
    emptyFloor,
    isNearFirstVertex,
    makeRoomId,
    removeRoom,
    roomFields,
    upsertRoom,
    withFloor,
    type EditorTool,
    type RoomFields,
  } from './model.ts';

  const buildings = campus.buildings.filter((b) => b.floors.length > 0);
  const today = new Date().toISOString().slice(0, 10);

  const initialBuilding = buildings.find((b) => buildingDetails.has(b.id))?.id ?? buildings[0].id;
  let buildingId = $state(initialBuilding);
  let floorId = $state('1');
  let detail: BuildingDetail = $state(loadDetail(initialBuilding));
  let dirty = $state(false);
  let tool: EditorTool = $state('room');

  let draft: Point[] = $state([]);
  let closed = $state(false);
  let editingId: string | undefined = $state();
  let fields: RoomFields = $state({ number: '', name: '', aliases: '' });
  let message = $state('');

  // 新しい階の背景画像(ローカルのファイルを読み込んで確認する)
  let newImageUrl = $state('');
  let newImageSrc = $state('');
  let newImageSize: { width: number; height: number } | undefined = $state();

  let svg: SVGSVGElement | undefined;

  const building = $derived(campus.buildings.find((b) => b.id === buildingId)!);
  const floor: Floor | undefined = $derived(detail.floors.find((f) => f.id === floorId));
  const imageUrl = $derived(
    floor
      ? newImageUrl && floor.image.src === newImageSrc
        ? newImageUrl
        : assetUrl(floor.image.src)
      : '',
  );
  const output = $derived(formatDataJson(detail));
  const issues = $derived(
    validateData({
      campus,
      buildings: {
        ...Object.fromEntries(buildingDetails),
        [detail.building]: detail,
      },
      // 画像の有無は npm run validate で確かめる
      imageExists: () => true,
    }).filter((i) => i.where.startsWith(`buildings/${detail.building}.json`)),
  );

  function loadDetail(id: string): BuildingDetail {
    const original = buildingDetails.get(id);
    return original ? structuredClone($state.snapshot(original)) : emptyBuildingDetail(id, today);
  }

  function resetDraft() {
    draft = [];
    closed = false;
    editingId = undefined;
    fields = { number: '', name: '', aliases: '' };
    message = '';
  }

  function changeBuilding(id: string) {
    if (dirty && !confirm('出力していない変更は失われます。建物を切り替えますか?')) return;
    buildingId = id;
    detail = loadDetail(id);
    floorId = campus.buildings.find((b) => b.id === id)?.floors[0]?.id ?? '1';
    dirty = false;
    resetDraft();
  }

  function changeFloor(id: string) {
    floorId = id;
    resetDraft();
  }

  function onImageFile(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    if (newImageUrl) URL.revokeObjectURL(newImageUrl);
    newImageUrl = URL.createObjectURL(file);
    newImageSrc = `floors/${buildingId}-${floorId}.webp`;
    const img = new Image();
    img.onload = () => (newImageSize = { width: img.naturalWidth, height: img.naturalHeight });
    img.src = newImageUrl;
  }

  function addFloor() {
    if (!newImageSize || !newImageSrc) return;
    detail = withFloor(
      detail,
      emptyFloor(floorId, { src: newImageSrc, ...newImageSize }),
      building.floors.map((f) => f.id),
    );
    dirty = true;
  }

  /** クリック位置を画像の座標に変える */
  function toImagePoint(e: MouseEvent): { point: Point; unitsPerPixel: number } | undefined {
    const ctm = svg?.getScreenCTM();
    if (!ctm) return undefined;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return { point: [p.x, p.y], unitsPerPixel: 1 / ctm.a };
  }

  function onCanvasClick(e: MouseEvent) {
    if (closed) {
      message = '多角形は閉じています。保存するか「取り消し」で描き直してください。';
      return;
    }
    const hit = toImagePoint(e);
    if (!hit) return;
    // 最初の頂点の近く(画面上で 12px 以内)をクリックしたら閉じる
    if (isNearFirstVertex(draft, hit.point, 12 * hit.unitsPerPixel)) {
      closed = true;
      return;
    }
    draft = addVertex(draft, hit.point);
    message = '';
  }

  // クリックを受ける透明な面。読み上げの対象ではないため、イベントは直接登録する
  function canvasClick(node: SVGRectElement) {
    svg = node.ownerSVGElement ?? undefined;
    node.addEventListener('click', onCanvasClick);
    return () => node.removeEventListener('click', onCanvasClick);
  }

  function saveRoom() {
    if (!floor) return;
    const existing = new Set(floor.rooms.map((r) => r.id).filter((id) => id !== editingId));
    const id =
      editingId && !fields.number.trim() && !/^\d/.test(editingId)
        ? editingId
        : makeRoomId(buildingId, floorId, fields.number, existing);
    if (existing.has(id)) {
      message = `ID「${id}」の部屋がすでにあります`;
      return;
    }
    const room = buildRoom(fields, draft, id);
    if (typeof room === 'string') {
      message = room;
      return;
    }
    const rooms = upsertRoom(floor.rooms, room, editingId);
    detail = withFloor(
      detail,
      { ...floor, rooms },
      building.floors.map((f) => f.id),
    );
    dirty = true;
    resetDraft();
    message = `「${room.number ?? room.name}」を保存しました。下の JSON に反映されています。`;
  }

  function editRoom(id: string) {
    const room = floor?.rooms.find((r) => r.id === id);
    if (!room) return;
    editingId = id;
    fields = roomFields(room);
    draft = room.polygon.map(([x, y]) => [x, y] as Point);
    closed = true;
    message = '';
  }

  function deleteRoom(id: string) {
    if (!floor || !confirm(`「${id}」を削除しますか?`)) return;
    detail = withFloor(
      detail,
      { ...floor, rooms: removeRoom(floor.rooms, id) },
      building.floors.map((f) => f.id),
    );
    dirty = true;
    resetDraft();
  }

  async function copyOutput() {
    await navigator.clipboard.writeText(output);
    message = 'JSON をコピーしました';
    dirty = false;
  }

  function downloadOutput() {
    const url = URL.createObjectURL(new Blob([output], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${buildingId}.json`;
    a.click();
    URL.revokeObjectURL(url);
    dirty = false;
  }
</script>

<div class="editor">
  <header>
    <h1>データ作成ツール</h1>
    <label>
      建物
      <select value={buildingId} onchange={(e) => changeBuilding(e.currentTarget.value)}>
        {#each buildings as b (b.id)}
          <option value={b.id}>{b.name}{buildingDetails.has(b.id) ? '' : '(データなし)'}</option>
        {/each}
      </select>
    </label>
    <label>
      階
      <select value={floorId} onchange={(e) => changeFloor(e.currentTarget.value)}>
        {#each building.floors as f (f.id)}
          <option value={f.id}>
            {f.label}{detail.floors.some((d) => d.id === f.id) ? '' : '(図なし)'}
          </option>
        {/each}
      </select>
    </label>
    <fieldset class="tools">
      <legend>置くもの</legend>
      <label><input type="radio" bind:group={tool} value="room" /> 部屋</label>
      <label class="disabled" title="P2 で追加する">
        <input type="radio" disabled /> 経路ノード
      </label>
      <label class="disabled" title="P2 で追加する"><input type="radio" disabled /> 経路</label>
    </fieldset>
  </header>

  <div class="body">
    <div class="canvas">
      {#if floor}
        <PanZoom
          width={floor.image.width}
          height={floor.image.height}
          label="編集中の階の図"
          maxZoom={20}
        >
          <image href={imageUrl} width={floor.image.width} height={floor.image.height} />
          {#each floor.rooms as room (room.id)}
            {@const [lx, ly] = representativePoint(room.polygon)}
            <polygon
              class="room"
              class:editing={room.id === editingId}
              points={toSvgPoints(room.polygon)}
            />
            <text class="room-label" x={lx} y={ly}>{room.number ?? room.name}</text>
          {/each}
          <rect
            class="hit"
            width={floor.image.width}
            height={floor.image.height}
            {@attach canvasClick}
          />
          {#if draft.length > 0}
            {#if closed}
              <polygon class="draft" points={toSvgPoints(draft)} />
            {:else}
              <polyline class="draft" points={toSvgPoints(draft)} />
            {/if}
            {#each draft as [x, y], i (i)}
              <circle class="vertex" class:first={i === 0} cx={x} cy={y} r={i === 0 ? 7 : 4} />
            {/each}
          {/if}
        </PanZoom>
      {:else}
        <div class="no-floor">
          <p>
            {building.name}
            {building.floors.find((f) => f.id === floorId)
              ?.label}の図はまだありません。背景画像を読み込んで階を追加します。
          </p>
          <label>画像ファイル <input type="file" accept="image/*" onchange={onImageFile} /></label>
          <label>
            public/ からのパス <input bind:value={newImageSrc} placeholder="floors/5-1.webp" />
          </label>
          {#if newImageSize}<p>大きさ: {newImageSize.width} × {newImageSize.height}</p>{/if}
          <button type="button" disabled={!newImageSize || !newImageSrc} onclick={addFloor}>
            この画像で階を追加
          </button>
          <p class="hint">画像ファイルは別途 public/ の上のパスに置いてください。</p>
        </div>
      {/if}
    </div>

    <aside>
      {#if floor && tool === 'room'}
        <section>
          <h2>{editingId ? `編集中: ${editingId}` : '新しい部屋'}</h2>
          <p class="hint">
            図をクリックして頂点を置き、最初の頂点をクリックするか「閉じる」で形を確定します。ドラッグで移動、ホイールで拡大できます。
          </p>
          <p>頂点 {draft.length} 個{closed ? '(閉じています)' : ''}</p>
          <div class="row">
            <button
              type="button"
              onclick={() => {
                draft = draft.slice(0, -1);
                closed = false;
              }}
              disabled={draft.length === 0}
            >
              1 点戻す
            </button>
            <button
              type="button"
              onclick={() => (closed = true)}
              disabled={closed || draft.length < 3}
            >
              閉じる
            </button>
            <button type="button" onclick={resetDraft}>取り消し</button>
            {#if editingId}
              <button
                type="button"
                onclick={() => {
                  draft = [];
                  closed = false;
                }}
              >
                形を描き直す
              </button>
            {/if}
          </div>
          <label>部屋番号 <input bind:value={fields.number} placeholder="5301" /></label>
          <label>室名 <input bind:value={fields.name} placeholder="コンピュータ演習室1" /></label>
          <label>
            別名(カンマ区切り) <input bind:value={fields.aliases} placeholder="WC, お手洗い" />
          </label>
          <button type="button" class="primary" onclick={saveRoom} disabled={!closed}>
            部屋を保存
          </button>
          {#if message}<p class="message" role="status">{message}</p>{/if}
        </section>

        <section>
          <h2>この階の部屋({floor.rooms.length})</h2>
          <ul class="rooms">
            {#each floor.rooms as room (room.id)}
              <li>
                <button type="button" class="link" onclick={() => editRoom(room.id)}>
                  {room.number ?? ''}
                  {room.name ?? ''}
                </button>
                <button type="button" class="small" onclick={() => deleteRoom(room.id)}>
                  削除
                </button>
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      <section>
        <h2>出力(data/buildings/{buildingId}.json){dirty ? ' ※未出力の変更あり' : ''}</h2>
        {#if issues.length > 0}
          <ul class="issues">
            {#each issues as issue, i (i)}
              <li class={issue.level}>
                {issue.level === 'error' ? 'エラー' : '警告'}: {issue.where.replace(
                  /^buildings\/[^ ]+ /,
                  '',
                )}: {issue.message}
              </li>
            {/each}
          </ul>
        {/if}
        <div class="row">
          <button type="button" onclick={copyOutput}>コピー</button>
          <button type="button" onclick={downloadOutput}>ダウンロード</button>
        </div>
        <textarea readonly rows="12" aria-label="出力する JSON">{output}</textarea>
        <p class="hint">
          この JSON で data/buildings/{buildingId}.json を置き換え、npm run validate
          で確認してください。
        </p>
      </section>
    </aside>
  </div>
</div>

<style>
  :global(body) {
    margin: 0;
    font-family: system-ui, sans-serif;
    font-size: 14px;
  }

  .editor {
    display: flex;
    flex-direction: column;
    height: 100dvh;
  }

  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    padding: 8px 12px;
    background: #2d3440;
    color: #fff;
  }

  h1 {
    margin: 0;
    font-size: 1rem;
  }

  h2 {
    margin: 0 0 6px;
    font-size: 0.95rem;
  }

  .tools {
    display: flex;
    gap: 10px;
    border: 1px solid #667;
    padding: 2px 8px;
  }

  .tools legend {
    font-size: 0.75rem;
  }

  .disabled {
    opacity: 0.5;
  }

  .body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-wrap: wrap;
  }

  .canvas {
    flex: 3 1 480px;
    min-height: 60vh;
    position: relative;
  }

  aside {
    flex: 1 1 320px;
    overflow-y: auto;
    padding: 8px 12px;
    border-left: 1px solid #ccc;
    max-height: 100%;
  }

  section {
    margin-bottom: 16px;
  }

  label {
    display: block;
    margin: 4px 0;
  }

  header label {
    display: inline-block;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 6px 0;
  }

  input:not([type]) {
    width: 100%;
    box-sizing: border-box;
  }

  textarea {
    width: 100%;
    box-sizing: border-box;
    font-family: ui-monospace, monospace;
    font-size: 12px;
  }

  .primary {
    margin-top: 6px;
    font-weight: 700;
  }

  .hint {
    color: #555;
    font-size: 0.8rem;
  }

  .message {
    color: #0b5;
  }

  .rooms {
    list-style: none;
    padding: 0;
    margin: 0;
    max-height: 200px;
    overflow-y: auto;
  }

  .rooms li {
    display: flex;
    justify-content: space-between;
  }

  .link {
    border: none;
    background: none;
    color: #1f5fa8;
    cursor: pointer;
    text-align: left;
  }

  .small {
    font-size: 0.75rem;
  }

  .issues .error {
    color: #c00;
  }

  .issues .warning {
    color: #a60;
  }

  .no-floor {
    padding: 16px;
  }

  .room {
    fill: rgb(46 125 220 / 12%);
    stroke: #2e7ddc;
    stroke-width: 2;
    pointer-events: none;
  }

  .room.editing {
    fill: none;
    stroke-dasharray: 6 4;
  }

  .room-label {
    font-size: 14px;
    fill: #1f4f8a;
    text-anchor: middle;
    pointer-events: none;
  }

  .hit {
    fill: transparent;
    cursor: crosshair;
  }

  .draft {
    fill: rgb(255 140 0 / 25%);
    stroke: #e67e00;
    stroke-width: 2;
    pointer-events: none;
  }

  polyline.draft {
    fill: none;
  }

  .vertex {
    fill: #e67e00;
    stroke: #fff;
    stroke-width: 1.5;
    pointer-events: none;
  }

  .vertex.first {
    fill: #fff;
    stroke: #e67e00;
    stroke-width: 3;
  }
</style>
