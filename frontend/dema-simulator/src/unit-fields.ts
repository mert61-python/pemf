/**
 * Yedi bobinin kedi içindeki |E| dosyası (`unit-fields/`, derleme aynen kopyalar). Dosya yoksa ya da okunamazsa |E| seçilemez, sayfanın gerisi
 * çalışır; geç gelen dosya geldiği anda uygulanır. Dosyanın açılması zayıf bilgisayarda birkaç saniye sürer: ilk çizimden sonra istenir.
 */
import type { Scene, UnitFields } from './scene';

async function read(base: string): Promise<UnitFields> {
  const file = (name: string) => new URL(`unit-fields/${name}`, base).href;
  const [decoder, response] = await Promise.all([import(/* @vite-ignore */ file('unit-fields.mjs')), fetch(file('unit-fields.bin'))]);
  if (!response.ok) throw new Error(`unit-fields.bin: ${response.status}`);
  return (decoder as { decodeUnitFields(data: ArrayBuffer): Promise<UnitFields> }).decodeUnitFields(await response.arrayBuffer());
}

export async function loadUnitFields(scene: Scene, base: string, packaged: boolean, load: (base: string) => Promise<UnitFields> = read): Promise<void> {
  if (!packaged) return;
  scene.fileComing = true;
  const file = await load(base).catch((error: unknown) => (console.warn('unit-fields', error), null));
  scene.fileComing = false;
  scene.setFile(file);
}
