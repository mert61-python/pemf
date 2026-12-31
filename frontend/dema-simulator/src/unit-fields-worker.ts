/** |E| dosyasını sayfanın dışında açar (`unit-fields.ts`). İleti: sahnenin nokta kümeleri → açılmış sayılar ya da nedeni. */
import { unpack } from './unit-fields';

const scope = globalThis as unknown as { addEventListener(type: 'message', run: (event: { data: Float64Array[] }) => void): void; postMessage(message: unknown, transfer?: Transferable[]): void };
const file = (name: string): string => new URL(/* @vite-ignore */ `../unit-fields/${name}`, import.meta.url).href;

scope.addEventListener('message', async ({ data }) => {
  try {
    const [decoder, response] = await Promise.all([import(/* @vite-ignore */ file('unit-fields.mjs')), fetch(file('unit-fields.bin'))]);
    if (!response.ok) throw new Error(`unit-fields.bin: ${response.status}`);
    const fields = unpack(await decoder.decodeUnitFields(await response.arrayBuffer()), data);
    scope.postMessage(fields, Object.values(fields.electric).flatMap((sets) => Object.values(sets).flat()).map((values) => values.buffer));
  } catch (error) {
    scope.postMessage({ problem: String(error) });
  }
});
