// 地図データ(data/ 以下の JSON)の型。形式の説明は docs/DATA.md を参照

/** 座標 [x, y]。全体図ではメートル、フロア図では図の座標(元にした間取り図の画素) */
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

/**
 * 部屋の種類(図の色分けに使う)。
 * room = 教室・研究室など(既定)、toilet = トイレ、common = ラウンジ・談話室・テラスなどの共用の場所
 */
export type RoomKind = 'room' | 'toilet' | 'common';

export interface Room {
  /** データ全体で一意な ID。番号がある部屋は番号と同じにする */
  id: string;
  /** 部屋番号(例: "5301")。番号のない部屋は省略する */
  number?: string;
  /** 室名 */
  name?: string;
  /** 検索用の別名 */
  aliases?: string[];
  /** 種類。省略時は room */
  kind?: RoomKind;
  /** 図に出す短い名前(例: "WC\n(女)")。"\n" で改行する。省略時は番号と室名 */
  mapLabel?: string;
  /** 部屋の領域(図の座標) */
  polygon: Point[];
  /** 代表点。省略時は多角形から求める */
  point?: Point;
}

/**
 * フロア図の図形の種類。部屋(Room)以外の、図を描くための形。
 * outline = 建物の外形(その階の床。廊下の色で塗る)、corridor = 廊下・ホール・ピロティ、
 * stairs = 階段、elevator = エレベーター、toilet = 部屋として登録しないトイレ(多目的トイレなど)、
 * void = 吹き抜け、outdoor = 中庭など屋外、other = その他の区画(設備・名前のない部屋など)
 */
export type FloorShapeKind =
  'outline' | 'corridor' | 'stairs' | 'elevator' | 'toilet' | 'void' | 'outdoor' | 'other';

export interface FloorShape {
  kind: FloorShapeKind;
  /** 図の座標 */
  polygon: Point[];
  /** 図に出す文字。省略時は種類ごとの既定(階段・EV・WC・吹き抜け)。"" で出さない。"\n" で改行 */
  label?: string;
}

export interface Floor {
  /** campus.json の floors[].id と対応する */
  id: string;
  /**
   * 図の大きさ(座標の範囲)。座標は元にした間取り図の画素で、部屋・図形・経路網で共通
   */
  width: number;
  height: number;
  /**
   * 図の 1 単位(画素)が何メートルか。経路の距離の計算に使う。
   * 公式の図は縮尺が正確でない略図のため、建物の輪郭の大きさから求めた目安の値
   */
  metersPerPixel?: number;
  /** 図を描くための図形。描く順(下から)に並べる。部屋はこの上に描く */
  shapes?: FloorShape[];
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
 * floor があるノードの座標はその階の図の座標(画素)、floor がないノード(屋外と、図のない建物の入口)は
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
