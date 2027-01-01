/**
 * Elmer hesabının durumu ve istekleri. Sunucuyla Studio konuşmaz: her istek uygulamaya gider, uygulama kendi kimliğiyle sorar
 * (`pemf.studio.elmer`). Uygulama yalnız burada adı geçen işleri ve sınırları denetlenmiş ölçüleri kabul eder.
 */
import { t } from './i18n';
import type { Channel } from './channel';
import type { Shape } from './own-cat';

export type ElmerStatus = {
  durum?: string;
  surum?: string;
  boyut?: number;
  kurulu_boyut?: number;
  inen?: number;
  yuzde?: number;
  yarim?: number;
  ileti?: string;
  hesap?: string;
  hesap_ileti?: string;
};
export type ElmerView = {
  kind: 'checking' | 'missing' | 'absent' | 'downloading' | 'unpacking' | 'ready' | 'busy' | 'failed' | 'unsupported';
  text: string;
  percent: number | null;
  download: string | null;
  cancel: boolean;
  remove: boolean;
  solve: boolean;
};

const size = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
export const bytes = (value: number | undefined, format: Intl.NumberFormat = size): string => {
  const mega = (value ?? 0) / 1e6;
  return mega >= 1000 ? `${format.format(mega / 1000)} GB` : `${format.format(Math.round(mega))} MB`;
};

/** Sunucunun durum nesnesi → ekranda ne yazar, hangi düğmeler görünür. `null` = henüz yanıt yok, `'missing'` = sunucuda bu bölüm yok. */
export function elmerView(status: KnownStatus, format?: Intl.NumberFormat): ElmerView {
  const view: ElmerView = { kind: 'checking', text: t('elmer.checking'), percent: null, download: null, cancel: false, remove: false, solve: false };
  if (status === null) return view;
  if (status === 'missing') return { ...view, kind: 'missing', text: t('elmer.missing') };
  const total = bytes(status.boyut, format), left = bytes((status.boyut ?? 0) - (status.yarim ?? 0), format);
  const download = status.yarim ? t('elmer.resume', { size: left }) : t('elmer.download', { size: total });
  switch (status.durum) {
    case 'iniyor':
      return { ...view, kind: 'downloading', percent: status.yuzde ?? 0, cancel: true,
        text: t('elmer.downloading', { percent: Math.floor(status.yuzde ?? 0), done: bytes(status.inen, format), total }) };
    case 'aciliyor':
      return { ...view, kind: 'unpacking', text: t('elmer.unpacking') };
    case 'hazir':
      return status.hesap
        ? { ...view, kind: 'busy', text: status.hesap_ileti || t('elmer.session'), remove: false }
        : { ...view, kind: 'ready', text: t('elmer.ready', { version: status.surum ?? '' }), remove: true, solve: true };
    case 'hata':
      return { ...view, kind: 'failed', text: status.ileti || t('elmer.failed'), download };
    case 'desteklenmiyor':
      return { ...view, kind: 'unsupported', text: status.ileti || t('elmer.unsupported') };
    default:
      return { ...view, kind: 'absent', text: t('elmer.absent', { size: total, disk: bytes(status.kurulu_boyut, format) }), download };
  }
}

export type KnownStatus = ElmerStatus | null | 'missing';
export const isMoving = (status: KnownStatus): boolean => status !== null && status !== 'missing' && (status.durum === 'iniyor' || status.durum === 'aciliyor');
/** Durum kaç ms'de bir sorulur. Bu bölümü olmayan (eski) sunucu da seyrek sorulur: güncellenince sayfa kendiliğinden öğrenir. */
export const pollEvery = (status: KnownStatus): number => (isMoving(status) ? 1000 : status === 'missing' ? 60_000 : 5000);

export type RunStatus = { id?: string; durum?: string; onunde?: number; yuzde?: number; ileti?: string };
export type Job = { state: 'running' | 'complete' | 'failed'; message: string };

/** Sunucunun hesap durumu → hocanın beklediği iş nesnesi (`cat-photo.js` 750 ms'de bir sorar). */
export function jobFrom(run: RunStatus): Job {
  switch (run.durum) {
    case 'sirada':
      return { state: 'running', message: run.onunde ? t('elmer.queued', { count: run.onunde }) : t('elmer.queuedNext') };
    case 'hesapliyor':
      return { state: 'running', message: t('elmer.running') };
    case 'bitti':
      return { state: 'complete', message: t('elmer.done') };
    case 'vazgecildi':
      return { state: 'failed', message: run.ileti || t('elmer.cancelled') };
    default:
      return { state: 'failed', message: run.ileti || t('elmer.failed') };
  }
}

export type ElmerRequest =
  | { is: 'durum' | 'indir' | 'indirmeIptal' | 'kaldir' }
  | { is: 'hesapla'; olcu: unknown }
  | { is: 'hesaplaKedi'; bicim: Shape }
  | { is: 'hesap' | 'sonuc' | 'hesapIptal'; id: string };

export const askElmer = <T>(channel: Pick<Channel, 'request'>, request: ElmerRequest): Promise<T> => channel.request<T>({ tur: 'pemf.studio.elmer', ...request });

/** Hocanın `api()` işlevinin Elmer uçları uygulamaya, gerisi eskisi gibi pakete gider. Başlatılan hesabın kimliği `started`e verilir. */
export function studioApi(original: typeof api, channel: Pick<Channel, 'request'>, started: (id: string) => void): typeof api {
  return async (url, options) => {
    if (url === 'api/cat-runs') {
      const run = await askElmer<RunStatus>(channel, { is: 'hesapla', olcu: JSON.parse(options?.body ?? '{}') });
      started(String(run.id));
      return run;
    }
    const [, id, result] = /^api\/runs\/([0-9a-f]+)(\/result)?$/.exec(url) ?? [];
    if (!id) return original(url, options);
    return result ? askElmer(channel, { is: 'sonuc', id }) : jobFrom(await askElmer<RunStatus>(channel, { is: 'hesap', id }));
  };
}
