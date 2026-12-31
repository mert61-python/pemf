/** Kabin sayfasının hesapsız mantığı: geri alma, «ne değişti» ve sonucu anlatan cümle. Sayılar sahnenin tablosundan gelir, burada üretilmez. */
import { t } from './i18n';
import type { Scenario } from './scene';

export type Reading = { mean: number; max: number };
/** Bölge (`''` = tüm vücut) → çizilen senaryoların değeri: önce güncel ayar, karşılaştırma varsa ardından saklanan. */
export type Readings = Map<string, Reading[]>;
export type Snapshot = { scenario: Scenario; compare: Scenario | null; region: string };

/**
 * Kullanıcının adımları. `field`: değişiklik bir sayı kutusunda yazılırken geldiyse o kutu; aynı kutudaki art arda tuşlar tek adımdır.
 * `commit` ne olduğunu söyler: durum aynı, yeni adım ya da süren yazım.
 */
export function createHistory(limit = 50) {
  let current: { key: string; value: Snapshot } | null = null, lastField: unknown = null;
  const past: { key: string; value: Snapshot }[] = [];
  return {
    commit(value: Snapshot, field: unknown = null): 'same' | 'step' | 'typing' {
      const key = JSON.stringify(value);
      if (current?.key === key) return 'same';
      const typing = field !== null && field === lastField;
      if (current && !typing) past.push(current);
      if (past.length > limit) past.shift();
      lastField = field;
      current = { key, value };
      return typing ? 'typing' : 'step';
    },
    undo(): Snapshot | null {
      const before = past.pop();
      if (!before) return null;
      current = before;
      lastField = null;
      return before.value;
    },
    get canUndo(): boolean {
      return past.length > 0;
    },
    /** Yeni çalışma açıldı: eski adımlar ona ait değildir. */
    clear(): void {
      past.length = 0;
      current = lastField = null;
    },
  };
}

export type Format = Pick<Intl.NumberFormat, 'format'>;

/** «%28 azaldı» · «%5 arttı» · «neredeyse aynı». Sıfırdan başlayan değişimin yüzdesi yoktur. */
export function changeText(before: number, now: number): string {
  if (!before) return now ? t('cabin.appeared') : t('cabin.same');
  const percent = Math.round((now / before - 1) * 100);
  if (!percent) return t('cabin.same');
  return percent > 0 ? t('cabin.more', { percent }) : t('cabin.less', { percent: -percent });
}

/** Sahnenin altındaki cümle: vücut ortalaması, en çok ve en az alan alan bölge. Karşılaştırmada iki yanın ortalaması ve en
 *  yüksek değeri (|E|'de %99'luk): ortalama az değişirken en yüksek değer kat kat artabilir. */
export function answerText(readings: Readings, names: Record<string, string>, unit: string, format: Format, most = t('cabin.highest')): string {
  const body = readings.get('');
  if (!body) return '';
  const [now, kept] = body, amount = (value: number) => `${format.format(value)} ${unit}`;
  if (kept) {
    return t('cabin.compared', { now: amount(now.mean), kept: amount(kept.mean), change: changeText(kept.mean, now.mean), most, nowMost: amount(now.max), keptMost: amount(kept.max) });
  }
  if (!now.mean) return t('cabin.empty');
  const parts = [...readings].filter(([region]) => region).map(([region, [{ mean }]]) => ({ name: names[region], mean })).sort((a, b) => b.mean - a.mean);
  const top = parts[0], least = parts[parts.length - 1];
  return t('cabin.answer', { mean: amount(now.mean), most: top.name, mostValue: format.format(top.mean), least: least.name, leastValue: format.format(least.mean) });
}

/** Son değişiklikten önceki ortalama; nicelik (|B| / |E|) değiştiyse ya da karşılaştırma açıksa söylenecek bir «önce» yoktur. */
export function beforeText(before: number | null, readings: Readings, unit: string, format: Format): string {
  const body = readings.get('');
  if (before === null || !body || body.length > 1) return '';
  return t('cabin.before', { before: `${format.format(before)} ${unit}`, change: changeText(before, body[0].mean) });
}

/** Sayı kutusuna yazılan kabul edilmediyse nedeni; kabul edildiyse boş. Eski değer kutuya geri döner. */
export function refusedText(field: { value: string; min: string; max: string; validity: Pick<ValidityState, 'valid' | 'badInput'> }, kept: number, format: Format): string {
  if (field.validity.valid && field.value !== '') return '';
  return t('cabin.refused', { min: format.format(Number(field.min)), max: format.format(Number(field.max)), kept: format.format(kept) });
}

/** Tablo çubuğu: bölgenin ortalaması, en yüksek ortalamaya göre (0–1). Karşılaştırmada çubuk yoktur: hangi yanın olduğu anlaşılmazdı. */
export function shares(readings: Readings): Map<string, number> {
  if ((readings.get('')?.length ?? 0) > 1) return new Map();
  const top = Math.max(...[...readings.values()].map(([now]) => now.mean));
  return new Map([...readings].map(([region, [now]]) => [region, top ? now.mean / top : 0]));
}
