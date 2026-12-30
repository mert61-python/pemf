/** Kedi hesabı formundaki Elmer bölümü: indir → iniyor (yüzde, durdur) → hazır → hesap (iptal). */
import { AppError } from './channel';
import { build, button } from './dom';
import { askElmer, type ElmerRequest, type ElmerStatus, elmerView, studioApi } from './elmer';
import { channel } from './host';
import { DIL, t } from './i18n';

const FAST_MS = 1000;
const SLOW_MS = 5000;

export function installElmerPanel(): void {
  const format = new Intl.NumberFormat(DIL, { maximumFractionDigits: 1 });
  let status: ElmerStatus | null | 'missing' = null, problem = '', runId = '', armed = false, asking = false;
  const text = build('p', { className: 'photo-note', id: 'elmer-status' });
  text.setAttribute('role', 'status');
  const bar = build('progress', { max: 100, id: 'elmer-progress' });
  bar.setAttribute('aria-label', t('elmer.progress'));
  const act = (request: ElmerRequest) => () => void ask(request);
  const download = button('', act({ is: 'indir' }), 'primary');
  const cancel = button(t('elmer.stop'), act({ is: 'indirmeIptal' }));
  const remove = button(t('elmer.remove'), () => {
    if (armed) void ask({ is: 'kaldir' });
    armed = !armed;
    show();
  });
  const cancelRun = button(t('elmer.cancelRun'), () => {
    cancelRun.disabled = true;
    askElmer(channel, { is: 'hesapIptal', id: runId }).catch(() => { cancelRun.disabled = false; });
  });
  download.id = 'elmer-download';
  const panel = build('div', { id: 'elmer-panel' }, text, bar, download, cancel, remove);
  el('solve-cat-field').before(panel);
  el('solve-cat-field').after(cancelRun);

  function show(): void {
    const view = elmerView(status, format);
    const line = problem || view.text;
    if (text.textContent !== line) text.textContent = line;
    panel.dataset.state = view.kind;
    bar.hidden = view.percent === null;
    bar.value = view.percent ?? 0;
    download.hidden = view.download === null;
    download.textContent = view.download;
    cancel.hidden = !view.cancel;
    remove.hidden = !view.remove || catFieldBusy;
    remove.textContent = armed ? t('elmer.removeAgain') : t('elmer.remove');
    cancelRun.hidden = !catFieldBusy || !runId;
    document.body.classList.toggle('elmer-ready', view.solve || catFieldBusy);
  }

  async function ask(request: ElmerRequest): Promise<void> {
    if (asking && request.is === 'durum') return;
    asking = true;
    try {
      status = (await askElmer<ElmerStatus | null>(channel, request)) ?? null;
      problem = '';
    } catch (error) {
      if (error instanceof AppError && error.code === 'yok') status = 'missing';
      else problem = (error as Error).message;
    }
    asking = false;
    show();
  }

  window.api = studioApi(window.api, channel, (id) => {
    runId = id;
    cancelRun.disabled = false;
    show();
  });
  // CW-FT-50'nin yalnız hazır çözümü vardır: çöz düğmesi görünmez, Enter ile gönderim de hesap başlatmaz.
  document.addEventListener('submit', (event) => {
    if ((event.target as HTMLElement).id !== 'setup-form') return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  el('cat-results-go').addEventListener('click', () => {
    if (!document.body.classList.contains('elmer-ready')) panel.scrollIntoView({ block: 'center' });
  });

  let last = 0;
  const tick = (): void => {
    show();
    const moving = status !== null && status !== 'missing' && (status.durum === 'iniyor' || status.durum === 'aciliyor');
    const visible = !document.hidden && (!el('cat-page').hidden || moving);
    if (!visible || Date.now() - last < (moving ? FAST_MS : SLOW_MS)) return;
    last = Date.now();
    void ask({ is: 'durum' });
  };
  setInterval(tick, FAST_MS);
  tick();
}
