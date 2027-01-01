/**
 * Hocanın renkleri → programın renkleri (`frontend/ui/src/theme/tokens.ts`), derlemede. Ekranı çizen her renk ya `COLOURS`'ta karşılığıyla ya da
 * `KEPT`'te durur; ikisinde de olmayan renk derlemeyi durdurur: kaynağın yeni sürümündeki yabancı renk fark edilmeden ürüne giremez.
 * Oyunun ve bulmacanın çizimleri (`PICTURES`) resimdir, çevrilmez.
 */
const PLACE = { page: '#071a1c', surface: '#0c2628', raised: '#123336', selected: '#1a4144', line: '#1f4346', edge: '#4f8583' };
const INK = { text: '#eef6f3', second: '#bcd3cd', third: '#93b2ac', accent: '#ffc24b', onAccent: '#1d1600', warn: '#ffb98a', data: '#62aeaa', pale: '#cdeeea' };

const groups: [to: string, from: string[]][] = [
  [PLACE.page, ['#10151b', '#111a23', '#111820']],
  [PLACE.surface, ['#181f28', '#151c24', '#18212b', '#17232d', '#171f28', '#1a3a40']],
  [PLACE.raised, ['#141c25', '#202b36', '#202c39', '#263543', '#314854']],
  [PLACE.selected, ['#26323d', '#34414d', '#253a3d', '#203336', '#29423f']],
  [PLACE.line, ['#303d4a', '#2a3540', '#324452', '#334350', '#405361', '#3c4c59']],
  [PLACE.edge, ['#344d55', '#49606b', '#41505e', '#435661', '#405763', '#3c5060']],
  [INK.text, ['#e8eef4']],
  [INK.second, ['#9cabbb', '#b7c6d1', '#c3d8de', '#b4c3cc', '#b1c4d4', '#b3c4d3', '#aec1d2', '#cbdbe4', '#c3d2db', '#b6cbd6', '#f2c26b', '#7dbcff', '#d3a6ff', '#ff9fb6']],
  [INK.third, ['#9fb1c4']],
  [INK.accent, ['#639c99', '#f8b57a', '#ffb47a']],
  ['#ffd27a', ['#9cecdf']],
  [INK.onAccent, ['#0e2928']],
  [INK.warn, ['#ffba95', '#e7ad6b']],
  [INK.data, ['#7be6d2']],
  [INK.pale, ['#d5e0e8']],
];
/** Vurgu rengi hocada hem düğme hem eğri rengidir: sayfada bizim vurgumuz, tuvalde veri rengimiz olur. */
const SPLIT = '#79ded0';
export const COLOURS: Record<string, string> = Object.fromEntries(groups.flatMap(([to, from]) => from.map((name) => [name, to])));

/** Alan renkleri (`heatColor` ile aynı), bobinlerin ve etiketlerinin renkleri, fotoğraf işaretleri, sarımlar, kedi çizimi. */
export const KEPT = new Set([
  '#131830', '#383b6e', '#227489', '#3daf9b', '#f6db74', '#22170d', '#e89e60', '#c3ced6', '#48545f', '#8be9d3', '#ffbe83', '#101927', '#f1ad6c', '#6cddd3',
  '#408d83', '#263b47', '#1a464f', '#1a2a34', '#9aeada', '#557a87', '#0a1017', '#000',
]);
const PICTURES = /^(cat-play|cat-figure|puzzle-play|puzzle-cat|field-puzzle)\.mjs$/;
/** Hocanın stil dosyasında oyunun başladığı kural: sonrası oyun ve bulmacanın kendi renkleridir. */
const GAME_RULES = '.play-layout {';

const split = (name: string): [colour: string, alpha: string] => (name.length === 9 ? [name.slice(0, 7), name.slice(7)] : name.length === 5 ? [name.slice(0, 4), name.slice(4)] : [name, '']);

export function recolour(file: string, source: string): string {
  if (!/\.(css|m?js)$/.test(file) || PICTURES.test(file)) return source;
  const css = file.endsWith('.css'), end = css && source.includes(GAME_RULES) ? source.indexOf(GAME_RULES) : source.length;
  const page = source.slice(0, end).replace(/#[0-9a-f]{3,8}\b/gi, (found) => {
    const [name, alpha] = split(found.toLowerCase());
    if (name === SPLIT) return (css ? INK.accent : INK.data) + alpha;
    if (KEPT.has(name)) return found;
    if (!COLOURS[name]) throw Error(`Programda karşılığı olmayan renk: ${file} — ${found} (tools/theme.ts → COLOURS ya da KEPT)`);
    return COLOURS[name] + alpha;
  });
  // Tuval yazıları da programın yazı tipiyle, okunur boyda.
  return (css ? page : page.replace(/"(?:11|12)px (?:(Segoe UI)|system-ui)/g, (_, named) => `"13px system-ui${named ? `, ${named}` : ''}`)) + source.slice(end);
}
