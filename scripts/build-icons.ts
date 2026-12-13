// サイトのアイコン(PWA・ホーム画面・ファビコン)を作る。青い地に白い地図のピンを描いた自作の図形。
// 依存を増やさないため、図形の内外を画素ごとに判定して塗り(4×4 の点で縁をなめらかにする)、
// Node 標準の zlib で PNG に書き出す。
// 使い方: node scripts/build-icons.ts  → public/icons/*.png と public/favicon.svg を書き出す
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const BLUE = [0x1f, 0x5f, 0xa8] as const;
const WHITE = [0xff, 0xff, 0xff] as const;

// ピンの形(画像の幅を 1 とした座標)。円の部分と、下の先端に向かう三角の部分からなる
const PIN = { cx: 0.5, cy: 0.42, r: 0.2, tipY: 0.76, hole: 0.075 };

/** ピンの白い部分の中か(中央の穴は除く) */
function inPin(x: number, y: number, scale = 1): boolean {
  const cx = 0.5 + (PIN.cx - 0.5) * scale;
  const cy = 0.5 + (PIN.cy - 0.5) * scale;
  const r = PIN.r * scale;
  const tipY = 0.5 + (PIN.tipY - 0.5) * scale;
  const dc = Math.hypot(x - cx, y - cy);
  if (dc <= PIN.hole * scale) return false;
  if (dc <= r) return true;
  // 先端から円への接線で挟まれた三角
  const d = tipY - cy;
  const qy = cy + (r * r) / d;
  const qx = r * Math.sqrt(1 - (r / d) ** 2);
  if (y < qy || y > tipY) return false;
  const half = (qx * (tipY - y)) / (tipY - qy);
  return Math.abs(x - cx) <= half;
}

/** 角を丸めた四角の中か(radius は幅に対する比。0 なら角なし) */
function inRoundedSquare(x: number, y: number, radius: number): boolean {
  if (radius === 0) return x >= 0 && x <= 1 && y >= 0 && y <= 1;
  const dx = Math.max(radius - x, x - (1 - radius), 0);
  const dy = Math.max(radius - y, y - (1 - radius), 0);
  return dx * dx + dy * dy <= radius * radius;
}

interface IconSpec {
  file: string;
  size: number;
  /** 背景の角の丸み。0 は四角いまま(maskable と apple-touch-icon は端末が切り抜く) */
  radius: number;
  /** ピンの大きさの倍率。maskable は安全領域(中央の円)に収まるよう小さくする */
  scale: number;
}

function render({ size, radius, scale }: IconSpec): Buffer {
  const SAMPLES = 4;
  const rows: Buffer[] = [];
  for (let py = 0; py < size; py++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let px = 0; px < size; px++) {
      let bg = 0;
      let pin = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const x = (px + (sx + 0.5) / SAMPLES) / size;
          const y = (py + (sy + 0.5) / SAMPLES) / size;
          if (!inRoundedSquare(x, y, radius)) continue;
          bg++;
          if (inPin(x, y, scale)) pin++;
        }
      }
      const total = SAMPLES * SAMPLES;
      const alpha = bg / total;
      const white = bg > 0 ? pin / bg : 0;
      const o = 1 + px * 4;
      for (let c = 0; c < 3; c++) {
        row[o + c] = Math.round(BLUE[c] * (1 - white) + WHITE[c] * white);
      }
      row[o + 3] = Math.round(alpha * 255);
    }
    rows.push(row);
  }
  return encodePng(size, size, Buffer.concat(rows));
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** 各行の先頭にフィルタ 0 を付けた RGBA の画素を PNG にする */
function encodePng(width: number, height: number, raw: Buffer): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // ビット深度
  header[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const ICONS: IconSpec[] = [
  { file: 'icon-192.png', size: 192, radius: 0.18, scale: 1 },
  { file: 'icon-512.png', size: 512, radius: 0.18, scale: 1 },
  { file: 'icon-maskable-512.png', size: 512, radius: 0, scale: 0.8 },
  { file: 'apple-touch-icon.png', size: 180, radius: 0, scale: 0.9 },
];

mkdirSync('public/icons', { recursive: true });
for (const icon of ICONS) {
  writeFileSync(`public/icons/${icon.file}`, render(icon));
}

// ファビコンは同じ形を SVG で書く(座標は 100 × 100)
const d = PIN.tipY - PIN.cy;
const qy = PIN.cy + (PIN.r * PIN.r) / d;
const qx = PIN.r * Math.sqrt(1 - (PIN.r / d) ** 2);
const f = (v: number) => Math.round(v * 1000) / 10;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect width="100" height="100" rx="18" fill="#1f5fa8"/>
  <path fill="#fff" fill-rule="evenodd" d="M${f(PIN.cx - qx)} ${f(qy)}A${f(PIN.r)} ${f(PIN.r)} 0 1 1 ${f(PIN.cx + qx)} ${f(qy)}L${f(PIN.cx)} ${f(PIN.tipY)}ZM${f(PIN.cx - PIN.hole)} ${f(PIN.cy)}a${f(PIN.hole)} ${f(PIN.hole)} 0 1 0 ${f(PIN.hole * 2)} 0a${f(PIN.hole)} ${f(PIN.hole)} 0 1 0 ${f(-PIN.hole * 2)} 0Z"/>
</svg>
`;
writeFileSync('public/favicon.svg', svg);
console.log(`public/icons に ${ICONS.length} 件、public/favicon.svg を書き出しました`);
