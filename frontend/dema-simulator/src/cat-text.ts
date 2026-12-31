/** Kediyi anlatan cümleler: hangi kediye bakılıyor, ölçü neden alınamadı, kedi neden sığmıyor. */
import { DIL, t } from './i18n';
import { COIL_MAP } from './live';
import { fitScale, type Measure, type Measures } from './own-cat';
import type { CatProblem } from './scene-cats';

const format = new Intl.NumberFormat(DIL, { maximumFractionDigits: 1 });
const UNIT: Record<Measure, string> = { length: 'cm', weight: 'kg', height: 'cm' };
const amount = (name: Measure, value: number): string => `${format.format(value)} ${UNIT[name]}`;

/** «28 cm, 3,4 kg» · «Standart kedi»; karşılaştırmanın başlığında ve kayıtlarda. */
export function catName(measures: Measures | undefined): string {
  const fitted = measures && fitScale(measures);
  return fitted ? `${amount('length', fitted.values.length)}, ${amount('weight', fitted.values.weight)}` : t('cat.standard');
}

/** Sahnedeki kedinin tam adı; kestirilen ölçü öyle yazılır. `pinned`: karşılaştırmada saklanan yanın kedisi (yoksa karşılaştırma da yok). */
export function catLine(measures: Measures | undefined, pinned?: { cat?: Measures }): string {
  if (pinned && (measures || pinned.cat)) return t('cat.shownBoth', { a: catName(pinned.cat), b: catName(measures) });
  const fitted = measures && fitScale(measures);
  if (!fitted) return t('cat.shownStandard');
  const told = (name: Measure): string => {
    const text = amount(name, fitted.values[name]);
    return fitted.estimated.includes(name) ? t('cat.estimated', { value: text }) : text;
  };
  return t('cat.shownOwn', { length: told('length'), weight: told('weight'), height: told('height') });
}

const REGION = {
  ear: () => t('cat.region.ear'), head: () => t('cat.region.head'), neck: () => t('cat.region.neck'), foreleg: () => t('cat.region.foreleg'),
  hindleg: () => t('cat.region.hindleg'), torso: () => t('cat.region.torso'),
} as Record<string, () => string>;

export function problemText(blocked: CatProblem): string {
  if (blocked.kind === 'range') {
    const { why, low, high } = blocked.problem;
    // Yuvarlama aralığın içine doğrudur: yazılan sınır kabul edilir.
    const limits = { low: format.format(Math.ceil(low * 10 - 1e-6) / 10), high: format.format(Math.floor(high * 10 + 1e-6) / 10) };
    if (why === 'length') return t('cat.rangeLength', limits);
    if (why === 'flat' && low) return t('cat.rangeHeight', limits);
    if (why === 'noLength') return t('cat.rangeNoLength', limits);
    return why === 'flat' ? t('cat.rangeTogether') : t('cat.rangeWeight', limits);
  }
  const { coil, region } = blocked.place.touches!, part = REGION[region]();
  const where = coil === null ? t('cat.touchesFrame', { part }) : t('cat.touchesCoil', { part, coil: COIL_MAP.find((item) => item.studio === coil + 1)!.device });
  return `${blocked.placement === 'frame' ? t('cat.noRoomFrame') : t('cat.noRoomCoils')} ${where}`;
}
