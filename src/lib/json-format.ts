// data/ の JSON を書き出す形式。座標の配列を 1 行にまとめ、差分を読みやすくする。
// データ作成ツールと生成スクリプトの両方で使い、出力をそのまま貼り付けられるようにする

const MAX_INLINE = 100;

function isPrimitive(value: unknown): boolean {
  return value === null || typeof value !== 'object';
}

function inline(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(inline).join(', ')}]`;
  if (isPrimitive(value)) return JSON.stringify(value);
  const entries = Object.entries(value as Record<string, unknown>).filter(
    ([, v]) => v !== undefined,
  );
  return `{ ${entries.map(([k, v]) => `${JSON.stringify(k)}: ${inline(v)}`).join(', ')} }`;
}

function format(value: unknown, indent: string): string {
  if (isPrimitive(value)) return JSON.stringify(value);
  const inner = indent + '  ';
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    // 数値や文字列だけの配列(座標・別名)は 1 行にする
    if (value.every(isPrimitive)) return inline(value);
    // 座標の並び(多角形)は収まれば 1 行、収まらなければ 1 点 1 行
    if (value.every((v) => Array.isArray(v) && v.every(isPrimitive))) {
      const line = inline(value);
      if (indent.length + line.length <= MAX_INLINE) return line;
    }
    return `[\n${value.map((v) => inner + format(v, inner)).join(',\n')}\n${indent}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).filter(
    ([, v]) => v !== undefined,
  );
  if (entries.length === 0) return '{}';
  // 値がすべて単純な短いオブジェクト(階の一覧など)は 1 行にする
  if (entries.every(([, v]) => isPrimitive(v))) {
    const line = inline(value);
    if (indent.length + line.length <= MAX_INLINE) return line;
  }
  return `{\n${entries
    .map(([k, v]) => `${inner}${JSON.stringify(k)}: ${format(v, inner)}`)
    .join(',\n')}\n${indent}}`;
}

/** data/ 用の JSON 文字列(末尾に改行を付ける) */
export function formatDataJson(value: unknown): string {
  return format(value, '') + '\n';
}
