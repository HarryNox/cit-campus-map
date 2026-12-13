// フロア図の文字(部屋番号・室名・「階段」など)を、部屋や図形の中に収まる大きさで置く。
// 画像の文字の代わりに図の座標で描くため、拡大しても形の中に収まったまま重ならない
import { boundingBox, representativePoint, signedArea } from './geometry.ts';
import type { FloorShape, FloorShapeKind, Point, Room } from './types.ts';

export interface LabelLine {
  text: string;
  x: number;
  /** 文字の上下の中央(dominant-baseline: central で描く) */
  y: number;
}

export interface LabelLayout {
  lines: LabelLine[];
  fontSize: number;
}

export interface LabelOptions {
  /** 文字の大きさの上限(図の座標の単位) */
  maxFont: number;
  /** 文字の大きさの下限。形が小さくても、これより小さくはしない(拡大すれば読める) */
  minFont?: number;
}

/** 行の高さ(文字の大きさに対する比) */
const LINE_HEIGHT = 1.15;
/** 縦書きの 1 文字の送り */
const VERTICAL_STEP = 1.05;

/** 文字の幅のおおよその値(文字の大きさに対する比)。全角は 1、半角は狭く見積もる */
export function textWidthEm(text: string): number {
  let width = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (code > 0xff) width += 1;
    else if ('()[] .・,'.includes(ch)) width += 0.35;
    else if (/[A-Z]/.test(ch)) width += 0.72;
    else width += 0.6;
  }
  return width;
}

/** 点を通る水平線(axis = x)または垂直線(axis = y)で切ったとき、点を含む内側の区間の長さ */
function spanAt(polygon: readonly Point[], [px, py]: Point, axis: 'x' | 'y'): number {
  const [a, b] = axis === 'x' ? [0, 1] : [1, 0];
  const cuts: number[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i];
    const q = polygon[(i + 1) % polygon.length];
    const t = axis === 'x' ? py : px;
    if (p[b] > t !== q[b] > t) cuts.push(p[a] + ((t - p[b]) * (q[a] - p[a])) / (q[b] - p[b]));
  }
  cuts.sort((m, n) => m - n);
  const s = axis === 'x' ? px : py;
  for (let i = 0; i + 1 < cuts.length; i += 2) {
    if (cuts[i] <= s && s <= cuts[i + 1]) return cuts[i + 1] - cuts[i];
  }
  const box = boundingBox(polygon);
  return axis === 'x' ? box.width : box.height;
}

/**
 * 文字を形の中に置く。改行("\n")で行を分ける。
 * 1 行の全角だけの文字で、縦長の形なら縦書きにする(「ラウンジ」「講師控室」など)
 */
export function layoutLabel(
  text: string,
  polygon: readonly Point[],
  { maxFont, minFont = 6 }: LabelOptions,
): LabelLayout | undefined {
  const lines = text.split('\n').filter((l) => l.trim() !== '');
  if (lines.length === 0 || polygon.length < 3) return undefined;
  const center = representativePoint(polygon);
  // 形が四角から離れる(斜めの辺がある)ほど、中心を通る幅より実際に使える幅は狭い
  const box = boundingBox(polygon);
  const fill =
    box.width * box.height > 0 ? Math.abs(signedArea(polygon)) / (box.width * box.height) : 1;
  const shrink = Math.min(1, Math.sqrt(fill) + 0.05);
  const availW = spanAt(polygon, center, 'x') * shrink * 0.86 - 4;
  const availH = spanAt(polygon, center, 'y') * shrink * 0.86 - 4;
  const clamp = (v: number) => Math.max(minFont, Math.min(maxFont, v));

  const widest = Math.max(...lines.map(textWidthEm));
  const horizontal = clamp(Math.min(availW / widest, availH / (lines.length * LINE_HEIGHT)));

  const chars = [...lines[0]];
  const canVertical =
    lines.length === 1 && chars.length > 1 && chars.every((c) => c.codePointAt(0)! > 0xff);
  const vertical = canVertical
    ? clamp(Math.min(availW, availH / (chars.length * VERTICAL_STEP)))
    : 0;

  if (vertical > horizontal * 1.25) {
    const step = vertical * VERTICAL_STEP;
    const top = center[1] - (step * (chars.length - 1)) / 2;
    return {
      fontSize: round(vertical),
      lines: chars.map((c, i) => ({ text: c, x: round(center[0]), y: round(top + step * i) })),
    };
  }
  const step = horizontal * LINE_HEIGHT;
  const top = center[1] - (step * (lines.length - 1)) / 2;
  return {
    fontSize: round(horizontal),
    lines: lines.map((l, i) => ({ text: l, x: round(center[0]), y: round(top + step * i) })),
  };
}

function round(v: number): number {
  return Math.round(v * 10) / 10;
}

/** 図形の種類ごとの既定の文字。outline・corridor・other は既定では出さない */
export const SHAPE_DEFAULT_LABELS: Record<FloorShapeKind, string> = {
  outline: '',
  corridor: '',
  stairs: '階段',
  elevator: 'EV',
  toilet: 'WC',
  void: '吹き抜け',
  outdoor: '',
  other: '',
};

export function shapeLabel(shape: FloorShape): string {
  return shape.label ?? SHAPE_DEFAULT_LABELS[shape.kind] ?? '';
}

/** 部屋の図に出す文字。mapLabel がなければ番号と室名を 2 行にする */
export function roomMapLabel(room: Room): string {
  if (room.mapLabel !== undefined) return room.mapLabel;
  return [room.number, room.name].filter(Boolean).join('\n');
}
