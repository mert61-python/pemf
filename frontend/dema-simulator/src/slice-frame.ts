/**
 * Doku kesitinin çevresindeki boşluğu atar. Pencere bütün kesitlerde aynı boydadır ve dokuyu izler: kaydırıcı oynarken ölçek zıplamaz, yalnız
 * daha büyük bir kesit gelirse pencere büyür. Boyutlar ve ölçek çubuğu dosyanın voksel aralığından gelmeye devam eder.
 */
export type Slice = { pixels: { readonly length: number; [index: number]: number }; width: number; height: number; spacing: number[] };
const MARGIN = 6;

function bounds({ pixels, width, height }: Slice): [left: number, right: number, top: number, bottom: number] | null {
  let [left, right, top, bottom] = [width, -1, height, -1];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!pixels[y * width + x]) continue;
    [left, right, top, bottom] = [Math.min(left, x), Math.max(right, x), Math.min(top, y), y];
  }
  return right < 0 ? null : [left, right, top, bottom];
}

/** `study` ya da düzlem değişince pencere baştan ölçülür. */
export function createSliceFrame() {
  let seen: unknown = null, plane = -1, size = [0, 0];
  return <T extends Slice>(slice: T, study: unknown, at: number): T => {
    if (study !== seen || at !== plane) [seen, plane, size] = [study, at, [0, 0]];
    const found = bounds(slice);
    if (!found) return slice;
    const [left, right, top, bottom] = found, needed = [right - left + 1, bottom - top + 1], full = [slice.width, slice.height];
    size = size.map((value, i) => Math.min(full[i], Math.max(value, needed[i] + 2 * MARGIN)));
    const place = (low: number, high: number, span: number, limit: number): number => Math.max(0, Math.min(limit - span, Math.round((low + high + 1 - span) / 2)));
    const [width, height] = size, x0 = place(left, right, width, slice.width), y0 = place(top, bottom, height, slice.height);
    const pixels = new (slice.pixels.constructor as new (length: number) => Slice['pixels'])(width * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) pixels[y * width + x] = slice.pixels[(y + y0) * slice.width + x + x0];
    return { ...slice, pixels, width, height };
  };
}
