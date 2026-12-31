/**
 * Canlı seans: uygulamanın 2 Hz durum iletisi → 3B sahnenin senaryosu (tepe akım, faz, frekans).
 *
 * Bobin sırası ve yönü `coil-map.json`'dan gelir. Akım ölçülüyorsa ölçülen tepe değeri kullanılır; ölçülmüyorsa (algılayıcı bugün kapalı,
 * Y154) AI Pro'nun kabinde ölçülmüş doluluk eğrisinden (`drive-curve.json`, Y816) hesaplanır; dalganın biçimi ve başka frekansa taşınması
 * ürünün R–L modelidir (`pemf_ai.focus.field.AlanModeli`). Hocanın dalga modelinde olduğu gibi |B| TEPE akımla ölçeklenir. |E| akımın değişim
 * hızıyla orantılıdır ve cihaz sinüs değil darbe sürer: o anki en dik eğim kullanılır. Bobinler arası açı, darbenin temel bileşeninin
 * açısıdır (darbe başı gecikmesi + darbenin yarısı).
 */
import coilMap from './coil-map.json';
import curve from './drive-curve.json';

export type DeviceCoil = {
  bobin: number;
  aktif: boolean;
  frekansHz: number | null;
  dutyYuzde: number | null;
  fazDerece: number | null;
  surusKipi: 'tek' | 'cift' | null;
};
/** `durdurmaTeyidi`: durdurmayı kart doğrulamadı (`yok`) ya da yanıtı bekleniyor. Sunucu bobinleri yanıttan önce de kapalı bildirir. */
export type DeviceStatus = { cihazBagli: boolean; acilDurdur: boolean; durdurmaTeyidi?: 'bekleniyor' | 'yok' | null; bobinler: DeviceCoil[] };
export type DeviceCurrent = { bobin: number; tepeA: number | null; doygun: boolean | null };
/** `swing` (A): en dik eğimi bu bobininkiyle aynı olan sinüsün genliği, |E| için; yoksa akım zaten sinüstür. */
export type SceneCoil = { on: boolean; current: number; phase: number; frequency?: number; swing?: number };
/** `phase` hesabın açısı (darbenin temel bileşeni), `phaseSetting` kullanıcının Kontrol'de gördüğü faz ayarı. `running`: cihaz bobini çalışıyor
 *  bildirdi; doluluğu 0 gelen (kart %1'in altını 0 yazar) çalışan bobin alan üretmez (`on` yanlış) ama «kapalı» değildir. */
export type LiveCoil = SceneCoil & { device: number; running: boolean; frequency: number; duty: number; phaseSetting: number; measured: boolean };
export type LiveState = 'waiting' | 'stale' | 'offline' | 'stopping' | 'unconfirmed' | 'estop' | 'stopped' | 'running';
/** Bobinlerin ne yaptığı biliniyor mu. Bilinmiyorsa ekran ne alan ne de «kapalı» yazar. */
export const fieldKnown = (state: LiveState): boolean => state === 'running' || state === 'estop' || state === 'stopped';

/** Bu süre boyunca durum iletisi gelmezse sahne "canlı" sayılmaz (ikiz sözleşmesi v1 ile aynı süre). */
export const STALE_MS = 3000;
/** `gain`: AI Pro'nun kabinde ölçülerek ayarlanmış alanı ÷ hocanın ideal bobin alanı (Y816); |B|'ye de |E|'ye de uygulanır (`field-source.ts`). */
export const COIL_MAP: readonly { device: number; gain: number; studio: number; flip: boolean }[] = coilMap.coils;
/** Artı yönü sahnede ters olan bobinlerin cihazdaki numaraları, cümle içinde: «3 ve 7». */
export const reversedCoils = (language: string): string =>
  new Intl.ListFormat(language).format(COIL_MAP.filter((coil) => coil.flip).map((coil) => String(coil.device)));
/** Ürünün akım modeli: besleme, bobin direnci ve indüktansı, kapalı yarıda sönüm katı. */
export const DRIVE = { volt: 24, ohm: 8.7, henry: 0.027, decay: 1.5 };

/** R–L modeli: kararlı durumda darbenin tepe akımı (A) ve en dik eğimi (A/sn). Çift yönlüde iki yarının darbesi eşittir ve yarı periyodu aşamaz. */
export function pulse(duty: number, frequency: number, bipolar: boolean, decay = DRIVE.decay): { peak: number; slope: number } {
  const limit = bipolar ? 0.5 : 1, on = Math.min(Math.max(duty, 0), limit);
  if (!on || !(frequency > 0)) return { peak: 0, slope: 0 };
  const rate = DRIVE.ohm / DRIVE.henry, full = DRIVE.volt / DRIVE.ohm, sign = bipolar ? 1 : -1;
  const rise = Math.exp((-on * rate) / frequency), fall = Math.exp((-decay * (limit - on) * rate) / frequency);
  const peak = (full * (1 - rise)) / (1 + sign * rise * fall);
  const start = rate * (full + sign * peak * fall), end = on < limit ? decay * rate * peak : 0; // darbenin başı ve bitişi
  return { peak, slope: Math.max(start, end) };
}

/** Doğrusal ara değer; eğrinin sıfır doluluktaki akımı sıfırdır. */
function between(row: readonly number[], duty: number): number {
  const i = curve.duty.findIndex((next) => duty <= next), from = i ? curve.duty[i - 1] : 0, before = i ? row[i - 1] : 0;
  return before + ((row[i] - before) * (duty - from)) / (curve.duty[i] - from);
}

/**
 * Cihaz bobininin tepe akımı ve en dik eğimi, AI Pro'nun eğrisiyle. Eğri %50'ye kadar ölçüldü; üstünde ve başka frekansta R–L modelinin
 * oranıyla sürdürülür, akım dolulukla azalmaz (`AlanModeli.a_tab` ile aynı kural). Bobin 6–7 yalnız tek yönlüdür (eğrileri kendi
 * satırlarında); 1–5 tek yönlü sürülünce ayrı ölçülmüş eğri geçerlidir.
 */
export function drive(device: number, duty: number, frequency: number, bipolar: boolean): { peak: number; slope: number } {
  const turned = !bipolar && device <= curve.unipolar.length, decay = turned ? curve.unipolarDecay : DRIVE.decay;
  const model = pulse(duty, frequency, bipolar, decay);
  if (!model.peak) return model;
  const row = (turned ? curve.unipolar : curve.native)[device - 1], last = curve.duty[curve.duty.length - 1];
  const correction = turned ? ((curve.correction as Record<string, number[]>)[String(frequency)]?.[device - 1] ?? 1) : 1;
  const at = (value: number): number => {
    const known = Math.min(value, last);
    return (correction * between(row, known) * pulse(value, frequency, bipolar, decay).peak) / pulse(known, curve.frequency, bipolar, decay).peak;
  };
  let peak = at(duty);
  for (let step = 0.01; step < duty; step += 0.01) peak = Math.max(peak, at(step));
  return { peak, slope: (model.slope / model.peak) * peak };
}

const wrap = (degrees: number): number => ((((degrees + 180) % 360) + 360) % 360) - 180;

export function liveState(status: DeviceStatus | null, receivedAt: number, now: number): LiveState {
  if (!status) return 'waiting';
  if (now - receivedAt > STALE_MS) return 'stale';
  const running = status.bobinler.some((coil) => coil.aktif);
  // Doğrulanmamış durdurma, kart kopsa da kilit açılsa da geçerlidir; yalnız yeniden sürülen bobin onu eskitir.
  if (status.durdurmaTeyidi === 'yok' && (status.acilDurdur || !running)) return 'unconfirmed';
  if (!status.cihazBagli) return 'offline';
  if (status.acilDurdur) return running || status.durdurmaTeyidi === 'bekleniyor' ? 'stopping' : 'estop';
  return running ? 'running' : 'stopped';
}

/** Sahnenin yedi bobini, cabinet.json sırasıyla. `running` dışındaki her durumda hepsi kapalıdır: alan sıfıra iner. */
export function liveCoils(status: DeviceStatus | null, currents: DeviceCurrent[], state: LiveState): LiveCoil[] {
  const coils: LiveCoil[] = [];
  for (const { device, studio, flip } of COIL_MAP) {
    const item = state === 'running' ? status?.bobinler.find((coil) => coil.bobin === device) : undefined;
    const duty = (item?.dutyYuzde ?? 0) / 100, frequency = item?.frekansHz ?? 0;
    const running = item?.aktif === true, on = running && duty > 0 && frequency > 0;
    const reading = currents.find((entry) => entry.bobin === device);
    const measured = on && reading !== undefined && reading.tepeA !== null && reading.doygun !== true;
    // Sürüş kipi bilinmiyorsa bobin 6–7 donanımda tek yönlü, ötekiler çift yönlüdür.
    const bipolar = item?.surusKipi ? item.surusKipi === 'cift' : device <= 5;
    const { peak, slope } = drive(device, on ? duty : 0, frequency, bipolar);
    const current = measured ? Math.abs(reading.tepeA as number) : peak;
    const swing = on ? ((current / peak) * slope) / (2 * Math.PI * frequency) : 0;
    const phaseSetting = item?.fazDerece ?? 0;
    const phase = on ? wrap(-phaseSetting - 180 * duty + (flip ? 180 : 0)) : 0;
    coils[studio - 1] = { device, running, on, current, swing, phase, frequency, duty, phaseSetting, measured };
  }
  return coils;
}

export type CurrentSource = 'none' | 'measured' | 'calculated' | 'mixed';

export function currentSource(coils: LiveCoil[]): CurrentSource {
  const active = coils.filter((coil) => coil.on), measured = active.filter((coil) => coil.measured).length;
  if (!active.length) return 'none';
  return measured === active.length ? 'measured' : measured ? 'mixed' : 'calculated';
}

export const frequencyCount = (coils: SceneCoil[]): number => new Set(coils.filter((coil) => coil.on).map((coil) => coil.frequency)).size;

/** Yeniden hesap gerektiren fark: aç / kapa, frekans, faz ya da akımda %1'den büyük değişim. */
export function sceneChanged(before: SceneCoil[] | null, after: SceneCoil[]): boolean {
  if (!before || before.length !== after.length) return true;
  return after.some((coil, i) => {
    const old = before[i];
    if (coil.on !== old.on || coil.frequency !== old.frequency) return true;
    return Math.abs(coil.current - old.current) > 0.01 * Math.max(coil.current, old.current) || Math.abs(wrap(coil.phase - old.phase)) > 1;
  });
}
