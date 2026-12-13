// 検索用の表記ゆれの吸収

/** ハイフンやダッシュに当たる文字(NFKC の後に残るもの) */
const DASHES = /[-‐‑‒–—―−﹣]/g;
const SPACES = /\s+/g;

/** ひらがなをカタカナにそろえる */
function toKatakana(text: string): string {
  return text.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
}

/**
 * 検索語と検索対象の両方に使う正規化。
 * 全角英数を半角に、英字を小文字に、ひらがなをカタカナにそろえ、空白とハイフンを除く。
 * 長音「ー」は室名(コンピュータ など)に使われるため残し、数字に挟まれたときだけハイフンとみなす。
 */
export function normalizeText(text: string): string {
  const s = toKatakana(text.normalize('NFKC').toLowerCase())
    .replace(SPACES, '')
    .replace(DASHES, '');
  return s.replace(/(\d)ー+(?=\d)/g, '$1');
}
