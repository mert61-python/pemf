/** Başlangıç sayfası: sekmenin ne yaptığı, en sık dört iş, kayıtlı çalışmalar, hazır örnekler. */
import { build } from './dom';
import { t } from './i18n';
import type { LiveCoil, LiveState } from './live';
import { liveText } from './live-panel';
import type { View } from './view-model';

function job(id: string, title: string, detail: string, run: () => void, className = 'job'): HTMLButtonElement {
  const card = build('button', { type: 'button', className, id }, build('strong', { textContent: title }), build('span', { textContent: detail }));
  card.addEventListener('click', run);
  return card;
}

/** Süren seans düğmesinin alt yazısı. Bobinlerin ne yaptığı bilinmiyorsa canlı görünümdeki cümlenin aynısı: «çalışmıyor» denmez. */
export function sessionLine(state: LiveState, coils: LiveCoil[]): string {
  if (state === 'running') return t('home.liveRunning', { count: coils.filter((coil) => coil.running).length });
  return state === 'stopped' ? t('home.liveNone') : liveText(state);
}

const FIRST = new Set(['vet-drive', 'vet-placements']);

export function installHome(go: (view: View) => void, live: boolean): { session(state: LiveState, coils: LiveCoil[]): void } {
  const example = (id: string) => () => document.querySelector<HTMLButtonElement>(`[data-example="${id}"]`)?.click();
  const session = job('job-live', t('home.live'), t('live.waiting'), () => go('live')), detail = session.lastChild as HTMLElement;
  const recent = el('recent-projects'), examples = document.querySelector('.examples') as HTMLElement, form = el('new-project');
  const fresh = build('details', { id: 'new-work', className: 'fold' }, build('summary', { textContent: t('home.newWork') }), form);
  // Akımı ve fazı anlatan örnekler kapalı bölümde: ilk bakışta yalnız iki kabin örneği durur.
  const more = build('ul', { id: 'example-more', className: 'example-list' });
  for (const card of document.querySelectorAll('[data-example]')) if (!FIRST.has((card as HTMLElement).dataset.example ?? '')) more.append(card.parentElement as HTMLElement);
  examples.append(build('details', { className: 'fold' }, build('summary', { textContent: t('home.examplesMore') }), more));
  const page = el('home-page');
  page.replaceChildren(
    el('home-notice'),
    build('div', { className: 'page-head' }, build('div', {}, build('h1', { textContent: t('home.title') }), build('p', { className: 'lead', textContent: t('home.lead') }))),
    build('div', { className: 'jobs' }, ...(live ? [session] : []),
      job('job-try', t('home.try'), t('home.tryText'), () => go('cabin')), job('job-measure', t('nav.measure'), t('home.measureText'), () => go('measure')),
      job('job-compare', t('home.compare'), t('home.compareText'), example('vet-placements'))),
    recent, examples,
    build('section', { className: 'panel home-panel' }, build('h2', { textContent: t('home.other') }), build('div', { className: 'jobs small' },
      job('job-slices', t('nav.slices'), t('home.slicesText'), () => go('slices')),
      job('job-play', el('nav-play').textContent ?? '', t('home.playText'), () => go('play'))),
      // Araştırma içindir: hekimin işi değildir, kapalı durur.
      build('details', { id: 'home-advanced', className: 'fold' }, build('summary', { textContent: t('home.advanced') }), job('job-single', t('single.title'), t('home.singleText'), () => go('single')))),
    fresh);
  // «Yeni çalışma» menüsü hocanın kodunda ad kutusuna odaklanır: kapalı bölümdeyse önce açılır.
  el('menu-new').addEventListener('click', () => { fresh.open = true; }, true);
  return {
    session(state, coils) {
      const line = sessionLine(state, coils);
      if (detail.textContent !== line) detail.textContent = line;
      session.dataset.state = state;
    },
  };
}
