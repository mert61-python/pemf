/**
 * Yedi bobinin kedi içindeki |E| dosyası: standart kedininki pakettedir (`unit-fields/`, derleme aynen kopyalar). Dosya yoksa ya da okunamazsa |E| seçilemez, sayfanın gerisi
 * çalışır; geç gelen dosya geldiği anda uygulanır.
 *
 * Dosyanın açılması zayıf bilgisayarda birkaç saniye sürer: ayrı iş parçacığında (`unit-fields-worker.ts`) açılır, sayfa donmaz. Oradan yalnız
 * sayılar gelir (`UnpackedFields`); büyüklük burada hocanın `combine()`'ıyla toplanır, çözücünün `magnitude`'u ile aynı tanımdır.
 */
import * as formula from '../upstream/web/coil-field.mjs';
import { t } from './i18n';
import type { Placement, Points, Scene, UnitFields } from './scene';

type Where = 'surface' | 'volume';
export type UnpackedFields = {
  header: UnitFields['header'];
  /** 1 A ve 1 Hz başına mV/m, [yerleşim][nokta kümesi][bobin]. */
  electric: Record<Placement, Record<Where, Float32Array[]>>;
  /** Dosyanın noktaları sahneninkilerle aynı mı. */
  fits: boolean;
};
type Decoded = UnitFields & { fields(placement: Placement, quantity: 'E', where: Where, frequency: number): { re: Float32Array[] } };

export const flat = (points: Points): Float64Array => Float64Array.from({ length: 3 * points.length }, (_, i) => points[Math.floor(i / 3)][i % 3]);
const unflat = (values: Float64Array): Points => Array.from({ length: values.length / 3 }, (_, i) => [...values.subarray(3 * i, 3 * i + 3)]);

/** İşçide: açılmış dosya → taşınacak sayılar. `sets`: sahnenin nokta kümeleri, boyları dosyanınkiyle eşlenir. */
export function unpack(file: Decoded, sets: Float64Array[]): UnpackedFields {
  const pick = (where: Where) => sets.find((set) => set.length === 3 * file.header.points[where]);
  const [surface, volume] = [pick('surface'), pick('volume')];
  const at = (placement: Placement) => ({ surface: file.fields(placement, 'E', 'surface', 1).re, volume: file.fields(placement, 'E', 'volume', 1).re });
  return { header: file.header, electric: { frame: at('frame'), coils: at('coils') }, fits: Boolean(surface && volume && file.matches(unflat(surface), unflat(volume))) };
}

/** Ana sayfada: taşınan sayılar → sahnenin kullandığı dosya. Yalnız işçiye gösterilen nokta kümeleri için geçerlidir. */
export function packed({ header, electric, fits }: UnpackedFields, sets: Points[]): UnitFields {
  return {
    header,
    matches: (surface, volume) => fits && sets.includes(surface) && sets.includes(volume),
    magnitude: ({ placement, where, frequency, coils }) => formula.combine(electric[placement][where], coils.map((coil) => ({ ...coil, current: frequency * coil.current }))),
  };
}

/** `bytes`: sunucunun çözdüğü, ölçüsü yazılan kedinin dosyası; yoksa paketteki standart dosya. */
function read(_base: string, sets: Points[], bytes?: ArrayBuffer): Promise<UnitFields> {
  const worker = new Worker('app/unit-fields-worker.js');
  return new Promise<UnitFields>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<UnpackedFields | { problem: string }>) => ('problem' in data ? reject(new Error(data.problem)) : resolve(packed(data, sets)));
    worker.onerror = (event) => reject(new Error(event.message));
    worker.postMessage({ sets: sets.map(flat), bytes });
  }).finally(() => worker.terminate());
}

export async function loadUnitFields(scene: Scene, base: string, packaged: boolean, load: (base: string, sets: Points[]) => Promise<UnitFields> = read): Promise<void> {
  if (!packaged) return;
  scene.fileComing = true;
  const file = await load(base, scene.pointSets).catch((error: unknown) => (console.warn('unit-fields', error), null));
  scene.fileComing = false;
  scene.setFile(file);
}

/** Sunucunun verdiği dosya (base64) → sahnenin kullandığı dosya; noktaları sahneninkilerle tutmayan dosya kabul edilmez. */
export async function openOwnFields(scene: Scene, base64: string, load: (base: string, sets: Points[], bytes: ArrayBuffer) => Promise<UnitFields> = read): Promise<UnitFields> {
  const text = atob(base64), sets = scene.pointSets;
  const file = await load('', sets, Uint8Array.from(text, (letter) => letter.charCodeAt(0)).buffer);
  const [surface, volume] = (['surface', 'volume'] as const).map((where) => sets.find((points) => points.length === file.header.points[where]));
  if (!surface || !volume || !file.matches(surface, volume)) throw new Error(t('own.failed'));
  return file;
}
