/** |E| dosyasını sayfanın dışında açar (`unit-fields.ts`). İleti: sahnenin nokta kümeleri ve varsa dosyanın kendisi → açılmış sayılar ya da nedeni. */
import { unpack } from './unit-fields';

const scope = globalThis as unknown as { addEventListener(type: 'message', run: (event: { data: { sets: Float64Array[]; bytes?: ArrayBuffer } }) => void): void; postMessage(message: unknown, transfer?: Transferable[]): void };
const file = (name: string): string => new URL(/* @vite-ignore */ `../unit-fields/${name}`, import.meta.url).href;

async function standard(): Promise<ArrayBuffer> {
  const response = await fetch(file('unit-fields.bin'));
  if (!response.ok) throw new Error(`unit-fields.bin: ${response.status}`);
  return response.arrayBuffer();
}

scope.addEventListener('message', async ({ data: { sets, bytes } }) => {
  try {
    const [decoder, packed] = await Promise.all([import(/* @vite-ignore */ file('unit-fields.mjs')), bytes ?? standard()]);
    const fields = unpack(await decoder.decodeUnitFields(packed), sets);
    scope.postMessage(fields, Object.values(fields.electric).flatMap((sets) => Object.values(sets).flat()).map((values) => values.buffer));
  } catch (error) {
    scope.postMessage({ problem: String(error) });
  }
});
