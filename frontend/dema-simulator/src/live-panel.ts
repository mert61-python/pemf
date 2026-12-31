/**
 * Canlı seans görünümü: uygulamanın gönderdiği bobin durumu sahneye uygulanır. Yalnız GÖSTERİR; cihaza giden bir ileti yoktur.
 *
 * Kullanıcının elle ayarı ayrı durur (`catScene` içindeki bobinler değişmez); görünümden çıkınca yerleşim, bölge ve görünüm geri gelir.
 * ACİL DURDUR'da ve bobinler durunca alan sıfıra iner ve ekran bunun nedenini yazar. Bobinlerin ne yaptığı bilinmiyorsa (3 sn durum
 * gelmedi, bağlantı koptu, durma doğrulanmadı) alan ve bobin değerleri gizlenir.
 */
import type { Channel, Message } from './channel';
import { build, button } from './dom';
import { DIL, t } from './i18n';
import { currentSource, type DeviceCurrent, type DeviceStatus, fieldKnown, frequencyCount, type LiveCoil, liveCoils, type LiveState, liveState, sceneChanged, STALE_MS } from './live';
import type { Scene } from './scene';

const TICK_MS = 500;
/** Süren seansta akım / faz oynadıkça yeniden hesap en çok saniyede bir; bobin açılıp kapanınca beklemeden. */
const REDRAW_MS = 1000;

export class LiveFeed {
  status: DeviceStatus | null = null;
  #at = 0;
  #currents: DeviceCurrent[] = [];
  #currentsAt = 0;

  onStatus(message: Message, now: number): void {
    if (!Array.isArray(message.bobinler)) return;
    this.status = message as unknown as DeviceStatus;
    this.#at = now;
  }
  onSensor(message: Message, now: number): void {
    this.#currents = Array.isArray(message.bobinAkimlari) ? (message.bobinAkimlari.filter(Boolean) as DeviceCurrent[]) : [];
    this.#currentsAt = now;
  }
  read(now: number): { state: LiveState; coils: LiveCoil[] } {
    const state = liveState(this.status, this.#at, now);
    return { state, coils: liveCoils(this.status, now - this.#currentsAt > STALE_MS ? [] : this.#currents, state) };
  }
}

/** Yeni okuma sahneyi yeniden çizdirmeli mi: açılıp kapanma hemen, öteki değişimler en çok saniyede bir. */
export function shouldRedraw(before: LiveCoil[] | null, after: LiveCoil[], sinceLast: number): boolean {
  if (!sceneChanged(before, after)) return false;
  return !before || sinceLast >= REDRAW_MS || after.some((coil, i) => coil.on !== before[i].on);
}

const STATE_TEXT: Record<Exclude<LiveState, 'running'>, () => string> = {
  waiting: () => t('live.waiting'),
  stale: () => t('live.stale'),
  offline: () => t('live.offline'),
  stopping: () => t('live.stopping'),
  unconfirmed: () => t('live.unconfirmed'),
  estop: () => t('live.estop'),
  stopped: () => t('live.stopped'),
};

export const liveText = (state: LiveState): string => (state === 'running' ? t('live.running') : STATE_TEXT[state]());

/** Tablonun altındaki açıklama: akımlar nereden geliyor, frekanslar ayrıysa alanlar nasıl birleşiyor. */
export function liveNote(state: LiveState, coils: LiveCoil[]): string {
  if (state !== 'running') return '';
  const source = currentSource(coils);
  const lines = [source === 'measured' ? t('live.measured') : source === 'mixed' ? t('live.mixed') : t('live.calculated')];
  if (frequencyCount(coils) > 1) lines.push(t('live.frequencies'));
  return lines.join(' ');
}

/** Uygulamanın canlı seans görünümü; açılıp kapanınca ve her durum okumasında dinleyicilere haber verir. */
export type LivePanel = {
  readonly open: boolean;
  enter(): void;
  leave(): void;
  onToggle: () => void;
  onState: (state: LiveState, coils: LiveCoil[]) => void;
};

export function installLivePanel(scene: Scene, channel: Channel): LivePanel {
  const format = new Intl.NumberFormat(DIL, { maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat(DIL, { style: 'percent', maximumFractionDigits: 1 });
  const feed = new LiveFeed();
  let shown: LiveCoil[] | null = null, drawnAt = 0, saved: { placement: string; region: string; view: string } | null = null;

  const toggle = button(t('live.open'), () => (saved ? leave() : enter()));
  toggle.id = 'live-toggle';
  const text = build('p', { id: 'live-status' });
  text.setAttribute('role', 'status');
  const rows = build('tbody');
  const head = build('tr', {}, ...[t('live.coil'), t('live.frequency'), t('live.duty'), t('live.phase'), t('live.current')].map((textContent) => build('th', { scope: 'col', textContent })));
  const table = build('table', { className: 'scene-summary live-table' }, build('thead', {}, head), rows);
  const note = build('p', { className: 'muted', id: 'live-note' });
  const panel = build('section', { id: 'live-panel', hidden: true }, text, table, note);
  panel.setAttribute('aria-label', t('live.title'));
  el('scene-summary').before(panel);
  (el('cat-view-title').parentElement as HTMLElement).append(toggle);

  function fill(state: LiveState, coils: LiveCoil[]): void {
    const line = liveText(state);
    if (text.textContent !== line) text.textContent = line;
    note.textContent = liveNote(state, coils);
    panel.dataset.state = state;
    document.body.classList.toggle('live-unknown', !fieldKnown(state));
    const names = [...el('coil-rows').querySelectorAll('[data-name]')].map((name) => name.textContent?.split(' · ')[1] ?? '');
    const byDevice = coils.map((coil) => ({ ...coil, place: names[coil.device - 1] })).sort((a, b) => a.device - b.device);
    rows.replaceChildren(...byDevice.map((coil) => {
      const cells = coil.running
        ? [`${format.format(coil.frequency)} Hz`, percent.format(coil.duty), `${format.format(coil.phaseSetting)}°`,
          `${format.format(coil.current)} A${coil.measured ? '' : ' *'}`]
        : ['—', '—', '—', fieldKnown(state) ? t('live.off') : '—'];
      return build('tr', {}, build('th', { scope: 'row', textContent: `${coil.device} · ${coil.place}` }), ...cells.map((value) => build('td', { textContent: value })));
    }));
  }

  function update(): void {
    const now = Date.now(), { state, coils } = feed.read(now);
    panelState.onState(state, coils);
    if (!saved) return;
    if (shouldRedraw(shown, coils, now - drawnAt)) {
      shown = coils;
      drawnAt = now;
      scene.live = { placement: 'coils', lower: 'ring', coils };
      renderCat();
    }
    fill(state, coils);
  }

  function enter(): void {
    if (saved) return;
    saved = { placement: el('cat-placement').value, region: el('cat-region').value, view: catView };
    catView = '3d';
    shown = null;
    mark();
    update();
  }

  /** `restore` yanlışsa (yeni proje açıldı) yalnız görünüm kapanır, yeni projenin ayarı kalır. */
  function leave(restore = true): void {
    if (saved && restore) {
      el('cat-placement').value = saved.placement;
      el('cat-region').value = saved.region;
      catView = saved.view;
    }
    saved = null;
    scene.live = null;
    document.body.classList.toggle('live-unknown', false);
    mark();
    renderCat();
  }

  function mark(): void {
    document.body.classList.toggle('live-session', saved !== null);
    panel.hidden = !saved;
    toggle.textContent = saved ? t('live.close') : t('live.open');
    toggle.setAttribute('aria-pressed', String(saved !== null));
    panelState.onToggle();
  }

  const panelState: LivePanel = { get open() { return saved !== null; }, enter, leave, onToggle: () => {}, onState: () => {} };

  const { activateProject } = window;
  window.activateProject = (...details) => {
    if (saved) leave(false);
    activateProject(...details);
  };
  mark();
  channel.on('pemf.ikiz.durum', (message) => {
    feed.onStatus(message, Date.now());
    update();
  });
  channel.on('pemf.ikiz.sensor', (message) => feed.onSensor(message, Date.now()));
  setInterval(update, TICK_MS);
  return panelState;
}
