/**
 * Canlı seans: uygulamanın 2 Hz durum iletisi → 3B sahnenin senaryosu (tepe akım, faz, frekans).
 *
 * Bobin sırası ve yönü `coil-map.json`'dan gelir. Akım ölçülüyorsa ölçülen tepe değeri kullanılır; ölçülmüyorsa ürünün 24 V kaynak ve R–L
 * bobin modeliyle (`pemf_ai.focus.field.rl_dalga_bicimi`, kapalı biçimi) hesaplanır. Hocanın dalga modelinde olduğu gibi |B| TEPE akımla
 * ölçeklenir. |E| akımın değişim hızıyla orantılıdır ve cihaz sinüs değil darbe sürer: o anki en dik eğim kullanılır. Bobinler arası açı,
 * darbenin temel bileşeninin açısıdır (darbe başı gecikmesi + darbenin yarısı).
 */
import coilMap from './coil-map.json';

export type DeviceCoil = {
  bobin: number;
  aktif: boolean;
  frekansHz: number | null;
  dutyYuzde: number | null;
  fazDerece: number | null;
  surusKipi: 'tek' | 'cift' | null;
};
export type DeviceStatus = { cihazBagli: boolean; acilDurdur: boolean; bobinler: DeviceCoil[] };
export type DeviceCurrent = { bobin: number; tepeA: number | null; doygun: boolean | null };
/** `swing` (A): en dik eğimi bu bobininkiyle aynı olan sinüsün genliği, |E| için; yoksa akım zaten sinüstür. */
export type SceneCoil = { on: boolean; current: number; phase: number; frequency?: number; swing?: number };
/** `phase` hesabın açısı (darbenin temel bileşeni), `phaseSetting` kullanıcının Kontrol'de gördüğü faz ayarı. */
export type LiveCoil = SceneCoil & { device: number; frequency: number; duty: number; phaseSetting: number; measured: boolean };
export type LiveState = 'waiting' | 'stale' | 'offline' | 'estop' | 'stopped' | 'running';

/** Bu süre boyunca durum iletisi gelmezse sahne "canlı" sayılmaz (ikiz sözleşmesi v1 ile aynı süre). */
export const STALE_MS = 3000;
export const COIL_MAP: readonly { device: number; studio: number; flip: boolean }[] = coilMap.coils;
/** Artı yönü sahnede ters olan bobinlerin cihazdaki numaraları, cümle içinde: «3 ve 7». */
export const reversedCoils = (language: string): string =>
  new Intl.ListFormat(language).format(COIL_MAP.filter((coil) => coil.flip).map((coil) => String(coil.device)));
/** Ürünün akım modeli: besleme, bobin direnci ve indüktansı, kapalı yarıda sönüm katı. */
export const DRIVE = { volt: 24, ohm: 8.7, henry: 0.027, decay: 1.5 };

/** Kararlı durumda darbenin tepe akımı (A) ve en dik eğimi (A/sn). Çift yönlüde iki yarının darbesi eşittir ve yarı periyodu aşamaz. */
export function pulse(duty: number, frequency: number, bipolar: boolean): { peak: number; slope: number } {
  const limit = bipolar ? 0.5 : 1, on = Math.min(Math.max(duty, 0), limit);
  if (!on || !(frequency > 0)) return { peak: 0, slope: 0 };
  const rate = DRIVE.ohm / DRIVE.henry, full = DRIVE.volt / DRIVE.ohm, sign = bipolar ? 1 : -1;
  const rise = Math.exp((-on * rate) / frequency), fall = Math.exp((-DRIVE.decay * (limit - on) * rate) / frequency);
  const peak = (full * (1 - rise)) / (1 + sign * rise * fall);
  const start = rate * (full + sign * peak * fall), end = on < limit ? DRIVE.decay * rate * peak : 0; // darbenin başı ve bitişi
  return { peak, slope: Math.max(start, end) };
}

const wrap = (degrees: number): number => ((((degrees + 180) % 360) + 360) % 360) - 180;

export function liveState(status: DeviceStatus | null, receivedAt: number, now: number): LiveState {
  if (!status) return 'waiting';
  if (now - receivedAt > STALE_MS) return 'stale';
  if (!status.cihazBagli) return 'offline';
  if (status.acilDurdur) return 'estop';
  return status.bobinler.some((coil) => coil.aktif) ? 'running' : 'stopped';
}

/** Sahnenin yedi bobini, cabinet.json sırasıyla. `running` dışındaki her durumda hepsi kapalıdır: alan sıfıra iner. */
export function liveCoils(status: DeviceStatus | null, currents: DeviceCurrent[], state: LiveState): LiveCoil[] {
  const coils: LiveCoil[] = [];
  for (const { device, studio, flip } of COIL_MAP) {
    const item = state === 'running' ? status?.bobinler.find((coil) => coil.bobin === device) : undefined;
    const duty = (item?.dutyYuzde ?? 0) / 100, frequency = item?.frekansHz ?? 0;
    const on = item?.aktif === true && duty > 0 && frequency > 0;
    const reading = currents.find((entry) => entry.bobin === device);
    const measured = on && reading !== undefined && reading.tepeA !== null && reading.doygun !== true;
    // Sürüş kipi bilinmiyorsa bobin 6–7 donanımda tek yönlü, ötekiler çift yönlüdür.
    const bipolar = item?.surusKipi ? item.surusKipi === 'cift' : device <= 5;
    const { peak, slope } = pulse(on ? duty : 0, frequency, bipolar);
    const current = measured ? Math.abs(reading.tepeA as number) : peak;
    const swing = on ? ((current / peak) * slope) / (2 * Math.PI * frequency) : 0;
    const phaseSetting = item?.fazDerece ?? 0;
    const phase = on ? wrap(-phaseSetting - 180 * duty + (flip ? 180 : 0)) : 0;
    coils[studio - 1] = { device, on, current, swing, phase, frequency, duty, phaseSetting, measured };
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
