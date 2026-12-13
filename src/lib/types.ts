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
