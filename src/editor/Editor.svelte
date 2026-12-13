<!--
  データ作成ツール(開発者用。npm run dev で /editor.html を開く。本番のビルドには含めない)。
  階の図の上をクリックして部屋や図形(外形・廊下・階段など)の多角形を置き、建物データの JSON を出力する。
  トレース用の下敷き画像は手元のファイルを選んで読み込む(ブラウザの中だけで使い、保存もコミットもしない)。
  経路網(ノード・エッジ)も階の図と全体図(屋外)の上で置き、data/graph.json を出力する。
-->
<script lang="ts">
  import FloorPlan from '../components/FloorPlan.svelte';
  import PanZoom from '../components/PanZoom.svelte';
  import { SHAPE_DEFAULT_LABELS } from '../lib/floor-label.ts';
  import { buildingDetails, campus, routeGraphData } from '../lib/data.ts';
  import { distanceToSegment, toSvgPath, toSvgPoints } from '../lib/geometry.ts';
  import { campusPosition } from '../lib/graph.ts';
  import { formatDataJson } from '../lib/json-format.ts';
  import type {
    BuildingDetail,
    Floor,
    FloorShapeKind,
    GraphNode,
    GraphNodeKind,
    Point,
    RoomKind,
    RouteGraphData,
  } from '../lib/types.ts';
  import { validateData } from '../lib/validate.ts';
  import {
    addEdge,
    addNode,
    addVertex,
    connectShaft,
    hitNode,
    makeNodeId,
    nearestRoom,
    removeEdge,
    removeNode,
    snapPoint,
    updateEdge,
    updateNode,
    buildRoom,
    emptyBuildingDetail,
    emptyFloor,
    isNearFirstVertex,
    makeRoomId,
    removeRoom,
    roomFields,
    upsertRoom,
    withFloor,
    buildShape,
    removeShape,
    shapeFields,
    upsertShape,
    type EditorTool,
    type RoomFields,
    type ShapeFields,
  } from './model.ts';

  const buildings = campus.buildings.filter((b) => b.floors.length > 0);
  const FLOOR_KINDS: GraphNodeKind[] = ['corridor', 'door', 'stairs', 'elevator', 'entrance'];
  const CAMPUS_KINDS: GraphNodeKind[] = ['outdoor', 'entrance'];
  const KIND_LABELS: Record<GraphNodeKind, string> = {
    corridor: '廊下',
    door: '扉',
    stairs: '階段',
    elevator: 'EV',
    entrance: '入口',
    outdoor: '屋外',
  };
  const SHAPE_KINDS: [FloorShapeKind, string][] = [
    ['outline', '建物の外形'],
    ['corridor', '廊下・ホール'],
    ['stairs', '階段'],
    ['elevator', 'エレベーター'],
    ['toilet', 'トイレ(部屋以外)'],
    ['void', '吹き抜け'],
    ['outdoor', '屋外(中庭など)'],
    ['other', 'その他の区画'],
  ];
  const SHAPE_KIND_LABELS = Object.fromEntries(SHAPE_KINDS) as Record<FloorShapeKind, string>;
  const ROOM_KINDS: [RoomKind, string][] = [
    ['room', '教室など'],
    ['toilet', 'トイレ'],
    ['common', 'ラウンジ・談話室など'],
  ];
  const EMPTY_ROOM_FIELDS: RoomFields = {
    number: '',
    name: '',
    aliases: '',
    kind: 'room',
    mapLabel: '',
  };
  const EMPTY_SHAPE_FIELDS: ShapeFields = { kind: 'corridor', label: '', noLabel: false };
  const EDGE_FLAGS = [
    ['closed', '通行不可'],
    ['steps', '段差あり(エレベーターモードで通らない)'],
    ['estimated', '推定'],
  ] as const;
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
  let fields: RoomFields = $state({ ...EMPTY_ROOM_FIELDS });
  /** 編集中の図形(shapes の位置)。新しい図形なら undefined */
  let editingShape: number | undefined = $state();
  let shapeInput: ShapeFields = $state({ ...EMPTY_SHAPE_FIELDS });
  let message = $state('');

  // トレース用の下敷き画像。階ごとに、手元のファイルから読み込んだものをこのページの中だけで使う
  // (URL.createObjectURL。サーバーにもリポジトリにも置かない)
  interface Trace {
    url: string;
    name: string;
    width: number;
    height: number;
  }
  let traces: Record<string, Trace> = $state({});
  let traceVisible = $state(true);
  let traceOpacity = $state(0.5);
  // 図のない階に新しく図を作るときの大きさ(下敷き画像を読み込むとその画素数になる)
  let newWidth = $state(0);
  let newHeight = $state(0);

  let svg: SVGSVGElement | undefined;

  // 経路網。建物をまたぐので、建物を切り替えても保つ
  let graph: RouteGraphData = $state(structuredClone($state.snapshot(routeGraphData)));
  let graphDirty = $state(false);
  /** 階の図ではなく全体図(屋外のノード・入口の位置)を編集する */
  let campusView = $state(false);
  let nodeKind: GraphNodeKind = $state('corridor');
  let newShaft = $state('');
  let newName = $state('');
  let selectedNode: string | undefined = $state();
  let selectedEdge: [string, string] | undefined = $state();
  /** エッジの道具で、次に結ぶ元のノード */
  let pendingFrom: string | undefined = $state();
  /** 次のクリックで選んだノードを動かす */
  let moving = $state(false);
  let graphMessage = $state('');

  const building = $derived(campus.buildings.find((b) => b.id === buildingId)!);
  const floor: Floor | undefined = $derived(detail.floors.find((f) => f.id === floorId));
  const trace: Trace | undefined = $derived(traces[`${buildingId}-${floorId}`]);
  /** 下敷き画像と図の縦横比が違う(図の大きさに引き伸ばして描く) */
  const traceMismatch = $derived(
    !!trace && !!floor && Math.abs(trace.width / trace.height - floor.width / floor.height) > 0.01,
  );
  const output = $derived(formatDataJson(detail));
  const graphOutput = $derived(formatDataJson(graph));

  /** いま見ている図の上のノード(全体図では屋外のノードと入口) */
  const visibleNodes = $derived(
    campusView
      ? graph.nodes.flatMap((node) => {
          const at = campusPosition(node);
          return at ? [{ node, at }] : [];
        })
      : graph.nodes
          .filter((n) => n.building === buildingId && n.floor === floorId)
          .map((node) => ({ node, at: [node.x, node.y] as Point })),
  );
  const visibleEdges = $derived.by(() => {
    const at = new Map(visibleNodes.map((v) => [v.node.id, v.at]));
    return graph.edges.flatMap((edge) => {
      const a = at.get(edge.from);
      const b = at.get(edge.to);
      // 全体図では屋外のエッジだけ、階の図では階の中のエッジだけを描く
      if (!a || !b || (campusView ? edge.kind !== 'outdoor' : edge.kind !== 'walk')) return [];
      return [{ edge, a, b }];
    });
  });
  const nodeRadius = $derived(campusView ? 1.2 : 6);
  const selected: GraphNode | undefined = $derived(graph.nodes.find((n) => n.id === selectedNode));
  const selectedEdgeData = $derived(
    selectedEdge
      ? graph.edges.find(
          (e) =>
            (e.from === selectedEdge![0] && e.to === selectedEdge![1]) ||
            (e.from === selectedEdge![1] && e.to === selectedEdge![0]),
        )
      : undefined,
  );
  const shaftsInBuilding = $derived([
    ...new Set(
      graph.nodes.filter((n) => n.building === buildingId && n.shaft).map((n) => n.shaft!),
    ),
  ]);
  const graphIssues = $derived(
    validateData({
      campus,
      buildings: {
        ...Object.fromEntries(buildingDetails),
        [detail.building]: detail,
      },
      graph,
    }).filter((i) => i.where.startsWith('graph.json')),
  );
  const issues = $derived(
    validateData({
      campus,
      buildings: {
        ...Object.fromEntries(buildingDetails),
        [detail.building]: detail,
      },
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
    fields = { ...EMPTY_ROOM_FIELDS };
    editingShape = undefined;
    shapeInput = { ...EMPTY_SHAPE_FIELDS, kind: shapeInput.kind };
    message = '';
  }

  function changeBuilding(id: string) {
    if (dirty && !confirm('出力していない変更は失われます。建物を切り替えますか?')) return;
    buildingId = id;
    detail = loadDetail(id);
    floorId = campus.buildings.find((b) => b.id === id)?.floors[0]?.id ?? '1';
    dirty = false;
    resetDraft();
    resetGraphSelection();
  }

  function changeFloor(id: string) {
    floorId = id;
    resetDraft();
    resetGraphSelection();
  }

  function resetGraphSelection() {
    selectedNode = undefined;
    selectedEdge = undefined;
    pendingFrom = undefined;
    moving = false;
    graphMessage = '';
  }

  function setGraph(next: RouteGraphData) {
    graph = next;
    graphDirty = true;
  }

  function createNode(point: Point) {
    const kind: GraphNodeKind = campusView
      ? nodeKind === 'entrance'
        ? 'entrance'
        : 'outdoor'
      : nodeKind === 'outdoor'
        ? 'corridor'
        : nodeKind;
    const [x, y] = campusView
      ? [Math.round(point[0] * 10) / 10, Math.round(point[1] * 10) / 10]
      : snapPoint(point);
    const place =
      kind === 'outdoor'
        ? {}
        : campusView
          ? { building: buildingId }
          : { building: buildingId, floor: floorId };
    const id = makeNodeId(kind, place, new Set(graph.nodes.map((n) => n.id)));
    const node: GraphNode = { id, kind, ...place, x, y };
    if (kind === 'door') {
      const room = floor && nearestRoom(floor.rooms, [x, y]);
      if (!room) {
        graphMessage = 'この階に部屋がありません';
        return;
      }
      node.room = room.id;
    }
    if (kind === 'stairs' || kind === 'elevator') {
      node.shaft = newShaft.trim() || `${buildingId}-${kind === 'stairs' ? 'stairs' : 'ev'}`;
    }
    if (newName.trim() && kind !== 'door' && kind !== 'corridor') node.name = newName.trim();
    if (kind === 'entrance') {
      node.estimated = true;
      // 階の図に置いた入口の全体図上の位置は、まず建物の名前の位置にし、全体図で動かす
      if (!campusView) node.campus = [...building.label];
    }
    setGraph(addNode(graph, node));
    selectedNode = id;
    selectedEdge = undefined;
    graphMessage = `${id} を置きました`;
  }

  function moveSelected(point: Point) {
    if (!selected) return;
    if (campusView) {
      const p: Point = [Math.round(point[0] * 10) / 10, Math.round(point[1] * 10) / 10];
      setGraph(
        updateNode(
          graph,
          selected.id,
          selected.floor !== undefined ? { campus: p } : { x: p[0], y: p[1] },
        ),
      );
    } else {
      const [x, y] = snapPoint(point);
      setGraph(updateNode(graph, selected.id, { x, y }));
    }
    moving = false;
  }

  function onGraphClick(point: Point, tolerance: number) {
    const hit = hitNode(
      visibleNodes.map((v) => ({ id: v.node.id, at: v.at })),
      point,
      tolerance,
    );
    if (tool === 'node') {
      if (moving && selected) moveSelected(point);
      else if (hit) {
        selectedNode = hit;
        selectedEdge = undefined;
      } else createNode(point);
      return;
    }
    // エッジの道具: ノードを順に押すと結ぶ(続けて押すと廊下をつなげて引ける)
    if (hit) {
      if (pendingFrom && pendingFrom !== hit) {
        const next = addEdge(graph, pendingFrom, hit);
        if (typeof next === 'string') graphMessage = next;
        else {
          setGraph(next);
          graphMessage = `${pendingFrom} と ${hit} を結びました`;
        }
      }
      pendingFrom = hit;
      selectedEdge = undefined;
      return;
    }
    const edgeHit = visibleEdges.find((v) => distanceToSegment(point, v.a, v.b) <= tolerance);
    pendingFrom = undefined;
    selectedEdge = edgeHit ? [edgeHit.edge.from, edgeHit.edge.to] : undefined;
  }

  function patchSelected(patch: Partial<Omit<GraphNode, 'id'>>) {
    if (selected) setGraph(updateNode(graph, selected.id, patch));
  }

  async function copyGraph() {
    await navigator.clipboard.writeText(graphOutput);
    graphMessage = 'graph.json をコピーしました';
    graphDirty = false;
  }

  function downloadGraph() {
    const url = URL.createObjectURL(new Blob([graphOutput], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'graph.json';
    a.click();
    URL.revokeObjectURL(url);
    graphDirty = false;
  }

  function onTraceFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const key = `${buildingId}-${floorId}`;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const previous = traces[key];
      if (previous) URL.revokeObjectURL(previous.url);
      traces[key] = { url, name: file.name, width: img.naturalWidth, height: img.naturalHeight };
      traceVisible = true;
      if (!floor) {
        newWidth = img.naturalWidth;
        newHeight = img.naturalHeight;
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      message = `画像「${file.name}」を読み込めません`;
    };
    img.src = url;
    // 同じファイルを選び直しても change が起きるようにする
    input.value = '';
  }

  function clearTrace() {
    const key = `${buildingId}-${floorId}`;
    const current = traces[key];
    if (!current) return;
    URL.revokeObjectURL(current.url);
    delete traces[key];
  }

  function addFloor() {
    if (!(newWidth > 0 && newHeight > 0)) return;
    detail = withFloor(
      detail,
      emptyFloor(floorId, { width: Math.round(newWidth), height: Math.round(newHeight) }),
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
    if (tool === 'node' || tool === 'edge') {
      const hit = toImagePoint(e);
      // 画面上で 12px 以内のノードを押したとみなす
      if (hit) onGraphClick(hit.point, 12 * hit.unitsPerPixel);
      return;
    }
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

  function saveShape() {
    if (!floor) return;
    const shape = buildShape(shapeInput, draft);
    if (typeof shape === 'string') {
      message = shape;
      return;
    }
    const shapes = upsertShape(floor.shapes ?? [], shape, editingShape);
    detail = withFloor(
      detail,
      { ...floor, shapes },
      building.floors.map((f) => f.id),
    );
    dirty = true;
    resetDraft();
    message = `${SHAPE_KIND_LABELS[shape.kind]}の図形を保存しました。下の JSON に反映されています。`;
  }

  function editShape(index: number) {
    const shape = floor?.shapes?.[index];
    if (!shape) return;
    editingShape = index;
    shapeInput = shapeFields(shape);
    draft = shape.polygon.map(([x, y]) => [x, y] as Point);
    closed = true;
    message = '';
  }

  function deleteShape(index: number) {
    const shape = floor?.shapes?.[index];
    if (!floor || !shape) return;
    if (!confirm(`図形「${SHAPE_KIND_LABELS[shape.kind]} ${shape.label ?? ''}」を削除しますか?`)) {
      return;
    }
    detail = withFloor(
      detail,
      { ...floor, shapes: removeShape(floor.shapes ?? [], index) },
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
      <legend>表示</legend>
      <label>
        <input
          type="radio"
          name="view"
          checked={!campusView}
          onchange={() => {
            campusView = false;
            if (nodeKind === 'outdoor') nodeKind = 'corridor';
            resetGraphSelection();
          }}
        /> 階の図
      </label>
      <label>
        <input
          type="radio"
          name="view"
          checked={campusView}
          onchange={() => {
            campusView = true;
            if (tool === 'room' || tool === 'shape') tool = 'node';
            if (nodeKind !== 'entrance') nodeKind = 'outdoor';
            resetDraft();
            resetGraphSelection();
          }}
        /> 全体図(屋外)
      </label>
    </fieldset>
    <fieldset class="tools">
      <legend>置くもの</legend>
      <label class:disabled={campusView}>
        <input
          type="radio"
          bind:group={tool}
          value="room"
          disabled={campusView}
          onchange={resetDraft}
        /> 部屋
      </label>
      <label class:disabled={campusView}>
        <input
          type="radio"
          bind:group={tool}
          value="shape"
          disabled={campusView}
          onchange={resetDraft}
        /> 図形
      </label>
      <label>
        <input type="radio" bind:group={tool} value="node" onchange={resetGraphSelection} /> 経路ノード
      </label>
      <label>
        <input type="radio" bind:group={tool} value="edge" onchange={resetGraphSelection} /> 経路(エッジ)
      </label>
    </fieldset>
  </header>

  <div class="body">
    <div class="canvas">
      {#snippet graphLayer()}
        <g class="graph" class:faded={tool === 'room' || tool === 'shape'}>
          {#each visibleEdges as v (v.edge.from + '\u0000' + v.edge.to)}
            <line
              class="edge"
              class:closed-edge={v.edge.closed}
              class:steps={v.edge.steps}
              class:estimated={v.edge.estimated}
              class:selected={selectedEdgeData === v.edge}
              x1={v.a[0]}
              y1={v.a[1]}
              x2={v.b[0]}
              y2={v.b[1]}
            />
          {/each}
          {#each visibleNodes as v (v.node.id)}
            <circle
              class="node {v.node.kind}"
              class:selected={v.node.id === selectedNode}
              class:pending={v.node.id === pendingFrom}
              class:estimated={v.node.estimated}
              cx={v.at[0]}
              cy={v.at[1]}
              r={nodeRadius}
            />
            {#if v.node.name || v.node.kind === 'door'}
              <text
                class="node-label"
                x={v.at[0] + nodeRadius * 1.4}
                y={v.at[1] - nodeRadius * 0.6}
                font-size={nodeRadius * 2}
              >
                {v.node.name ?? v.node.room}
              </text>
            {/if}
          {/each}
        </g>
      {/snippet}
      {#if campusView}
        <PanZoom
          width={campus.map.width}
          height={campus.map.height}
          label="全体図(屋外の経路網)"
          maxZoom={30}
        >
          <path class="site" d={toSvgPath([campus.site])} />
          {#each campus.buildings as b (b.id)}
            <path class="campus-building" d={toSvgPath([b.polygon, ...(b.holes ?? [])])} />
            <text class="campus-label" x={b.label[0]} y={b.label[1]}>{b.mapLabel ?? b.name}</text>
          {/each}
          {@render graphLayer()}
          <rect
            class="hit"
            width={campus.map.width}
            height={campus.map.height}
            {@attach canvasClick}
          />
        </PanZoom>
      {:else if floor}
        <PanZoom width={floor.width} height={floor.height} label="編集中の階の図" maxZoom={20}>
          <FloorPlan {floor} />
          {#if trace && traceVisible}
            <!-- 下敷きは図の大きさに合わせて描く(縦横比が違うときは画面に注意を出す) -->
            <image
              href={trace.url}
              width={floor.width}
              height={floor.height}
              preserveAspectRatio="none"
              opacity={traceOpacity}
            />
          {/if}
          {#each floor.rooms as room (room.id)}
            <polygon
              class="room"
              class:editing={room.id === editingId}
              points={toSvgPoints(room.polygon)}
            />
          {/each}
          {#if tool === 'shape'}
            {#each floor.shapes ?? [] as shape, i (i)}
              <polygon
                class="shape-outline"
                class:editing={i === editingShape}
                points={toSvgPoints(shape.polygon)}
              />
            {/each}
          {/if}
          {@render graphLayer()}
          <rect class="hit" width={floor.width} height={floor.height} {@attach canvasClick} />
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
            {building.floors.find((f) => f.id === floorId)?.label}の図はまだありません。
          </p>
          <p class="hint">
            下敷き画像(間取り図を画像にしたもの)を読み込むと、その画素数を図の大きさにします。座標は図の画素で、部屋・図形・経路網で共通です。
          </p>
          <label>
            下敷き画像(手元のファイル)
            <input type="file" accept="image/*" onchange={onTraceFile} />
          </label>
          <div class="row">
            <label>幅 <input type="number" min="1" bind:value={newWidth} /></label>
            <label>高さ <input type="number" min="1" bind:value={newHeight} /></label>
          </div>
          <button type="button" disabled={!(newWidth > 0 && newHeight > 0)} onclick={addFloor}>
            この大きさで階を追加
          </button>
        </div>
      {/if}
    </div>

    <aside>
      {#if !campusView && floor}
        <section>
          <h2>下敷き画像(トレース用)</h2>
          <label>
            画像を選ぶ <input type="file" accept="image/*" onchange={onTraceFile} />
          </label>
          {#if trace}
            <p class="hint">
              {trace.name}({trace.width} × {trace.height})。このページの中だけで使い、保存しません。
            </p>
            {#if traceMismatch}
              <p class="warning-text">
                図({floor.width} × {floor.height})と縦横比が違います。図の大きさに引き伸ばして表示しています。
              </p>
            {/if}
            <div class="row">
              <label><input type="checkbox" bind:checked={traceVisible} /> 表示</label>
              <label>
                濃さ
                <input type="range" min="0.1" max="1" step="0.05" bind:value={traceOpacity} />
              </label>
              <button type="button" onclick={clearTrace}>外す</button>
            </div>
          {:else}
            <p class="hint">
              間取り図の画像(materials/
              の資料から作ったもの)を選ぶと、図の上に重ねて表示します。図と同じ画素数の画像を使ってください。
            </p>
          {/if}
        </section>
      {/if}

      {#if floor && tool === 'shape'}
        <section>
          <h2>
            {editingShape !== undefined
              ? `編集中: 図形 ${editingShape + 1}(${SHAPE_KIND_LABELS[shapeInput.kind]})`
              : '新しい図形'}
          </h2>
          <p class="hint">
            部屋と同じように頂点を置いて形を閉じ、種類を選んで保存します。図形は一覧の順に下から描き、部屋はその上に描きます(外形は先頭に入ります)。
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
            {#if editingShape !== undefined}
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
          <label>
            種類
            <select bind:value={shapeInput.kind}>
              {#each SHAPE_KINDS as [kind, text] (kind)}
                <option value={kind}>{text}</option>
              {/each}
            </select>
          </label>
          <label>
            図に出す文字(空なら「{SHAPE_DEFAULT_LABELS[shapeInput.kind] || 'なし'}」。改行は \n)
            <input
              bind:value={shapeInput.label}
              disabled={shapeInput.noLabel}
              placeholder="東階段"
            />
          </label>
          <label><input type="checkbox" bind:checked={shapeInput.noLabel} /> 文字を出さない</label>
          <button type="button" class="primary" onclick={saveShape} disabled={!closed}>
            図形を保存
          </button>
          {#if message}<p class="message" role="status">{message}</p>{/if}
        </section>

        <section>
          <h2>この階の図形({floor.shapes?.length ?? 0})</h2>
          <ol class="rooms">
            {#each floor.shapes ?? [] as shape, i (i)}
              <li>
                <button type="button" class="link" onclick={() => editShape(i)}>
                  {SHAPE_KIND_LABELS[shape.kind]}
                  {shape.label ?? ''}
                </button>
                <button type="button" class="small" onclick={() => deleteShape(i)}>削除</button>
              </li>
            {/each}
          </ol>
        </section>
      {/if}

      {#if tool === 'node' || tool === 'edge'}
        <section>
          <h2>経路網({campusView ? '全体図' : `${building.name} ${floorId}階`})</h2>
          {#if tool === 'node'}
            <p class="hint">
              空いた所をクリックするとノードを置き、ノードをクリックすると選びます。{campusView
                ? '全体図では屋外のノードと入口を置きます。階のある入口は、選んで「位置を変える」で全体図上の位置を決めます。'
                : '扉は、クリックした位置の部屋(なければ最も近い部屋)に結び付きます。'}
            </p>
            <div class="kinds">
              {#each campusView ? CAMPUS_KINDS : FLOOR_KINDS as k (k)}
                <label>
                  <input type="radio" bind:group={nodeKind} value={k} />
                  {KIND_LABELS[k]}
                </label>
              {/each}
            </div>
            {#if nodeKind === 'stairs' || nodeKind === 'elevator'}
              <label>
                縦穴 ID(各階で同じにする)
                <input bind:value={newShaft} list="shafts" placeholder={`${buildingId}-east`} />
              </label>
            {/if}
            {#if nodeKind !== 'door' && nodeKind !== 'corridor'}
              <label>
                名前(案内に出す) <input bind:value={newName} placeholder="東階段・南口" />
              </label>
            {/if}
          {:else}
            <p class="hint">
              ノードを順にクリックすると結びます(続けて押すと線をつなげて引けます)。線をクリックすると選びます。種類(walk・outdoor・stairs・elevator)はノードから決まります。
            </p>
            {#if pendingFrom}<p>結ぶ元: {pendingFrom}</p>{/if}
          {/if}
          {#if graphMessage}<p class="message" role="status">{graphMessage}</p>{/if}
          <datalist id="shafts">
            {#each shaftsInBuilding as shaft (shaft)}<option value={shaft}></option>{/each}
          </datalist>
        </section>

        {#if selected}
          <section class="selected-panel">
            <h2>ノード {selected.id}({selected.kind})</h2>
            {#if selected.kind === 'door'}
              <label>
                部屋
                <select
                  value={selected.room}
                  onchange={(e) => patchSelected({ room: e.currentTarget.value })}
                >
                  {#each detail.floors.find((f) => f.id === selected.floor)?.rooms ?? [] as r (r.id)}
                    <option value={r.id}>{r.number ?? ''} {r.name ?? ''}</option>
                  {/each}
                </select>
              </label>
            {/if}
            {#if selected.kind === 'stairs' || selected.kind === 'elevator'}
              <label>
                縦穴 ID
                <input
                  value={selected.shaft ?? ''}
                  list="shafts"
                  onchange={(e) =>
                    patchSelected({ shaft: e.currentTarget.value.trim() || undefined })}
                />
              </label>
              <button
                type="button"
                onclick={() =>
                  setGraph(
                    connectShaft(
                      graph,
                      selected.building!,
                      selected.shaft ?? '',
                      // 選んだノードの建物の階順で隣り合う階を決める
                      campus.buildings
                        .find((b) => b.id === selected.building)
                        ?.floors.map((f) => f.id) ?? [],
                    ),
                  )}
              >
                上下の階の同じ縦穴と結ぶ
              </button>
            {/if}
            {#if selected.kind !== 'door' && selected.kind !== 'corridor'}
              <label>
                名前
                <input
                  value={selected.name ?? ''}
                  onchange={(e) =>
                    patchSelected({ name: e.currentTarget.value.trim() || undefined })}
                />
              </label>
            {/if}
            {#if selected.kind === 'entrance' && selected.floor !== undefined}
              <p>全体図上の位置: {selected.campus?.join(', ') ?? 'なし'}</p>
            {/if}
            <label>
              <input
                type="checkbox"
                checked={selected.estimated ?? false}
                onchange={(e) => patchSelected({ estimated: e.currentTarget.checked || undefined })}
              /> 推定で置いた
            </label>
            <label>
              メモ(根拠など)
              <input
                value={selected.note ?? ''}
                onchange={(e) => patchSelected({ note: e.currentTarget.value.trim() || undefined })}
              />
            </label>
            <div class="row">
              <button type="button" onclick={() => (moving = !moving)}>
                {moving ? '位置の変更をやめる' : '位置を変える(次のクリック)'}
              </button>
              <button
                type="button"
                onclick={() => {
                  setGraph(removeNode(graph, selected.id));
                  resetGraphSelection();
                }}
              >
                削除
              </button>
            </div>
          </section>
        {/if}

        {#if selectedEdgeData}
          {@const edge = selectedEdgeData}
          <section class="selected-panel">
            <h2>エッジ {edge.from} - {edge.to}({edge.kind})</h2>
            {#each EDGE_FLAGS as [key, text] (key)}
              <label>
                <input
                  type="checkbox"
                  checked={edge[key] ?? false}
                  onchange={(e) =>
                    setGraph(
                      updateEdge(graph, edge.from, edge.to, {
                        [key]: e.currentTarget.checked || undefined,
                      }),
                    )}
                />
                {text}
              </label>
            {/each}
            <label>
              メモ
              <input
                value={edge.note ?? ''}
                onchange={(e) =>
                  setGraph(
                    updateEdge(graph, edge.from, edge.to, {
                      note: e.currentTarget.value.trim() || undefined,
                    }),
                  )}
              />
            </label>
            <button
              type="button"
              onclick={() => {
                setGraph(removeEdge(graph, edge.from, edge.to));
                selectedEdge = undefined;
              }}
            >
              削除
            </button>
          </section>
        {/if}
      {/if}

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
          <label>
            種類(図の色)
            <select bind:value={fields.kind}>
              {#each ROOM_KINDS as [kind, text] (kind)}
                <option value={kind}>{text}</option>
              {/each}
            </select>
          </label>
          <label>
            図に出す文字(空なら番号と室名。改行は \n)
            <input bind:value={fields.mapLabel} placeholder="WC\n(女)" />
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
        <h2>出力(data/graph.json){graphDirty ? ' ※未出力の変更あり' : ''}</h2>
        {#if graphIssues.length > 0}
          <ul class="issues">
            {#each graphIssues as issue, i (i)}
              <li class={issue.level}>
                {issue.level === 'error' ? 'エラー' : '警告'}: {issue.where.replace(
                  /^graph\.json /,
                  '',
                )}: {issue.message}
              </li>
            {/each}
          </ul>
        {:else}
          <p class="hint">経路網の検証: 問題なし</p>
        {/if}
        <div class="row">
          <button type="button" onclick={copyGraph}>コピー</button>
          <button type="button" onclick={downloadGraph}>ダウンロード</button>
        </div>
        <textarea readonly rows="6" aria-label="出力する経路網の JSON">{graphOutput}</textarea>
      </section>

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
    fill: none;
    stroke: #2e7ddc;
    stroke-width: 2;
    pointer-events: none;
  }

  .room.editing {
    stroke-dasharray: 6 4;
  }

  .shape-outline {
    fill: none;
    stroke: #8e44ad;
    stroke-width: 1.5;
    stroke-dasharray: 5 3;
    pointer-events: none;
  }

  .shape-outline.editing {
    stroke: #e67e00;
    stroke-width: 3;
  }

  .warning-text {
    color: #a60;
    font-size: 0.8rem;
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

  .site {
    fill: #e6f0dc;
    stroke: #a9c79a;
    stroke-width: 0.5;
  }

  .campus-building {
    fill: #d5d8e0;
    stroke: #687086;
    stroke-width: 0.4;
    fill-rule: evenodd;
  }

  .campus-label {
    font-size: 5px;
    text-anchor: middle;
    fill: #333;
    pointer-events: none;
  }

  .graph {
    pointer-events: none;
  }

  .graph.faded {
    opacity: 0.45;
  }

  .edge {
    stroke: #d63031;
    stroke-width: 3px;
    vector-effect: non-scaling-stroke;
  }

  .edge.estimated {
    stroke-dasharray: 6 3;
  }

  .edge.steps {
    stroke: #8e44ad;
  }

  .edge.closed-edge {
    stroke: #555;
    stroke-dasharray: 2 3;
  }

  .edge.selected {
    stroke: #f39c12;
    stroke-width: 6px;
  }

  .node {
    fill: #d63031;
    stroke: #fff;
    stroke-width: 1.5px;
    vector-effect: non-scaling-stroke;
  }

  .node.door {
    fill: #1e8c46;
  }

  .node.stairs {
    fill: #8e44ad;
  }

  .node.elevator {
    fill: #222;
  }

  .node.entrance {
    fill: #f39c12;
  }

  .node.outdoor {
    fill: #2980b9;
  }

  .node.estimated {
    stroke: #f1c40f;
    stroke-width: 3px;
  }

  .node.selected,
  .node.pending {
    stroke: #000;
    stroke-width: 4px;
  }

  .node-label {
    fill: #222;
    paint-order: stroke;
    stroke: #fff;
    stroke-width: 0.3em;
  }

  .kinds {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
  }

  .kinds label {
    display: inline-block;
  }

  .selected-panel {
    padding: 6px;
    background: #f6f6f0;
    border: 1px solid #ddd;
  }

  .vertex.first {
    fill: #fff;
    stroke: #e67e00;
    stroke-width: 3;
  }
</style>
