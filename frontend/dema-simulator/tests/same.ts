/**
 * Büyük dizilerin (nokta, alan, dosya) eşitliği. `assert.deepEqual` burada KULLANILMAZ: tutmayınca iki dizinin farkını yazmaya çalışır, belleği dizinin
 * karesiyle büyür (32 KB'lık dosyada 7 GB) ve Node'un yığın sınırı onu durdurmaz. Burada yalnız ilk ayrılan yer söylenir.
 */
import assert from "node:assert/strict";

type Nested = ArrayLike<unknown> | null | undefined;
function difference(a: unknown, b: unknown, at = ""): string | null {
  if (Object.is(a, b)) return null;
  const [left, right] = [a, b] as Nested[];
  if (typeof a !== "object" || typeof b !== "object" || !left || !right) return `${at || "değer"}: ${String(a).slice(0, 60)} ≠ ${String(b).slice(0, 60)}`;
  if (left.length !== right.length) return `${at || "dizi"}: ${left.length} öğe ≠ ${right.length} öğe`;
  for (let i = 0; i < left.length; i++) {
    const found = difference(left[i], right[i], `${at}[${i}]`);
    if (found) return found;
  }
  return null;
}
export function same(a: Nested, b: Nested, note = ""): void {
  const found = difference(a, b);
  if (found) assert.fail(`${note} ${found}`.trim());
}
