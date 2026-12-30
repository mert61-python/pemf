/**
 * Yedi bobinin Elmer alan dosyası (E şeridi üretir, derleme `unit-fields/` altına aynen kopyalar). Dosya yoksa, okunamazsa ya da 15 sn'de
 * gelmezse sahne hocanın formülüyle çalışır; sonradan gelen dosya yine uygulanır.
 */
import type { Scene, UnitFields } from './scene';

export const FIELDS_LIMIT_MS = 15_000;

async function read(base: string): Promise<UnitFields> {
  const file = (name: string) => new URL(`unit-fields/${name}`, base).href;
  const [decoder, response] = await Promise.all([import(/* @vite-ignore */ file('unit-fields.mjs')), fetch(file('unit-fields.bin'))]);
  if (!response.ok) throw new Error(`unit-fields.bin: ${response.status}`);
  return (decoder as { decodeUnitFields(data: ArrayBuffer): Promise<UnitFields> }).decodeUnitFields(await response.arrayBuffer());
}

export function loadUnitFields(scene: Scene, base: string, packaged: boolean, load: (base: string) => Promise<UnitFields> = read): Promise<unknown> {
  if (!packaged) return Promise.resolve();
  const arrived = load(base).then((fields) => scene.setElmer(fields), (error: unknown) => console.warn('unit-fields', error));
  return new Promise((resolve) => {
    const limit = setTimeout(resolve, FIELDS_LIMIT_MS, undefined);
    void arrived.then(() => {
      clearTimeout(limit);
      resolve(undefined);
    });
  });
}
