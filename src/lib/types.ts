// 地図データ(data/ 以下の JSON)の型。形式の説明は docs/DATA.md を参照

/** 座標 [x, y]。全体図ではメートル、フロア図では背景画像の画素 */
export type Point = [number, number];

/** 出典 */
export interface Source {
  id: string;
  title: string;
  /** 発行元・作成者 */
  publisher: string;
  /** 年度や入手経路など */
  note?: string;
  /** 公開されている資料の URL。非公開の資料には書かない */
  url?: string;
  license?: string;
}

/** 建物の階。並び順は下の階から */
export interface FloorRef {
  /** URL とデータの参照に使う ID(例: "1") */
  id: string;
  /** 表示名(例: "1階") */
  label: string;
}

/** 緯度経度を全体図の座標(メートル)に変換するための値。P3 の現在地表示でも使う */
export interface Projection {
  /** 基準点の緯度経度 */
  origin: { lat: number; lon: number };
  /** 図の上方向が真北から東へ何度回っているか */
  rotationDeg: number;
  /** 回転後の座標に足す値 [x, y] */
  offset: Point;
}

export interface CampusBuilding {
  /** URL とデータの参照に使う ID(号館は番号の文字列) */
  id: string;
  /** 表示名(例: "5号館") */
  name: string;
  /** 号館の番号。部屋番号の規則の確認に使う */
  number?: number;
  /** 用途の説明 */
  description?: string;
  /** 検索用の別名 */
  aliases?: string[];
  /** 全体図に出す短い名前。省略時は name */
  mapLabel?: string;
  /** 階構成。空なら不明または対象外 */
  floors: FloorRef[];
  /** 外周 */
  polygon: Point[];
  /** 中庭などの穴 */
  holes?: Point[][];
  /** 名前を置く位置 */
  label: Point;
  /** 一覧や検索の対象外にする(学生寮など) */
  outOfScope?: boolean;
}

export interface Campus {
  /** データを最後に確認した日(YYYY-MM-DD) */
  lastVerified: string;
  /** 確認の方法(資料との照合のみ、現地で確認済み など) */
  verificationNote: string;
  sources: Source[];
  map: {
    width: number;
    height: number;
    projection: Projection;
    /** 全体図の出典(sources の id) */
    sources: string[];
  };
  /** 敷地の外周 */
  site: Point[];
  buildings: CampusBuilding[];
}

export interface Room {
  /** データ全体で一意な ID。番号がある部屋は番号と同じにする */
  id: string;
  /** 部屋番号(例: "5301")。番号のない部屋は省略する */
  number?: string;
  /** 室名 */
  name?: string;
  /** 検索用の別名 */
  aliases?: string[];
  /** 部屋の領域(背景画像の画素座標) */
  polygon: Point[];
  /** 代表点。省略時は多角形から求める */
  point?: Point;
}

export interface FloorImage {
  /** public/ からの相対パス */
  src: string;
  width: number;
  height: number;
}

export interface Floor {
  /** campus.json の floors[].id と対応する */
  id: string;
  image: FloorImage;
  /**
   * 背景画像の 1 画素が何メートルか。経路の距離の計算に使う。
   * 公式の図は縮尺が正確でない略図のため、建物の輪郭の大きさから求めた目安の値
   */
  metersPerPixel?: number;
  rooms: Room[];
}

/** data/buildings/<id>.json */
export interface BuildingDetail {
  /** campus.json の buildings[].id */
  building: string;
  lastVerified: string;
  verificationNote: string;
  /** フロア図の出典(sources の id) */
  sources: string[];
  /** 図がある階だけを並べる */
  floors: Floor[];
}

/** 経路網のノードの種類 */
export type GraphNodeKind = 'corridor' | 'door' | 'stairs' | 'elevator' | 'entrance' | 'outdoor';

/** 経路網のエッジの種類 */
export type GraphEdgeKind = 'walk' | 'stairs' | 'elevator' | 'outdoor';

/**
 * 経路網のノード。
 * floor があるノードの座標はその階の背景画像の画素、floor がないノード(屋外と、図のない建物の入口)は
 * 全体図のメートル
 */
export interface GraphNode {
  /** データ全体で一意な ID */
  id: string;
  kind: GraphNodeKind;
  /** 建物 ID。屋外のノードには書かない */
  building?: string;
  /** 階 ID */
  floor?: string;
  x: number;
  y: number;
  /** floor のある入口の、全体図上の位置(メートル)。屋外の経路とつなぐのに使う */
  campus?: Point;
  /** door: つながる部屋の ID */
  room?: string;
  /** stairs・elevator: 同じ縦穴を表す ID(例: "5-east")。各階のノードで同じ値にする */
  shaft?: string;
  /** 案内に出す名前(例: "東階段"、"南口") */
  name?: string;
  /** 資料から位置を確定できず、推定で置いた */
  estimated?: boolean;
  /** 根拠や注意 */
  note?: string;
}

export interface GraphEdge {
  from: string;
  to: string;
  kind: GraphEdgeKind;
  /** 通るコスト(メートル相当)。省略すると距離や階数から求める */
  cost?: number;
  /** 数段の段差がある。エレベーターモードでは通らない */
  steps?: boolean;
  /** 通行不可(夜間施錠・関係者専用など)。経路探索で使わない */
  closed?: boolean;
  estimated?: boolean;
  note?: string;
}

/** data/graph.json */
export interface RouteGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}
