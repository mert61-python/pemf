/** Hocanın betiklerinden SONRA koşar: zorunlu cümle, sayfa düzeni, alan kaynağı, canlı seans, Elmer bölümü, dosya kaydetme, telefon düzeni. */
import { installBack } from './back';
import { installCabin } from './cabin';
import { installCatPanel } from './cat-panel';
import { creditFooter } from './credit';
import { build } from './dom';
import { installDownloads, installLinks } from './downloads';
import { askElmer } from './elmer';
import { installElmerPanel } from './elmer-panel';
import { installFieldPanel } from './field-panel';
import { installFrame, installTilt } from './frame';
import { installHome } from './home';
import { channel, embedded, storage } from './host';
import { DIL, t } from './i18n';
import { installLayout } from './layout';
import { reversedCoils } from './live';
import { installLivePanel } from './live-panel';
import { installMapState } from './map-state';
import type { Measures } from './own-cat';
import { createOwnFields } from './own-fields';
import { scene } from './scene';
import { loadUnitFields, openOwnFields } from './unit-fields';
import { createArrival } from './view-model';
import { installViews } from './views';
import { warmUp } from './warm-up';

scene.canSolve = embedded;
const own = createOwnFields(scene, (request) => askElmer(channel, request), (alan) => openOwnFields(scene, alan), () => fieldPanel());
const fieldPanel = installFieldPanel(scene, own), live = installLivePanel(scene, channel);
scene.onFields = renderCat;

document.querySelector('.topbar')?.after(build('p', { id: 'studio-notice' }, build('strong', { textContent: t('notice') }), ' ', build('span', { textContent: t('notice2') })));
document.body.append(creditFooter());
el('coil-equal').before(build('p', { id: 'coil-note', className: 'muted', textContent: t('coils.note', { coils: reversedCoils(DIL) }) }));
el('puzzle-canvas').parentElement?.nextElementSibling?.after(build('p', { id: 'puzzle-source', className: 'muted', textContent: t('source.puzzle') }));
installTilt();
if (embedded) installElmerPanel();
installLayout();

const cats = installCatPanel(scene), cabin = installCabin(scene, cats), views = installViews(scene, live), home = installHome(views.go, embedded), arrival = createArrival();
scene.onDrawn = () => {
  own.drawn();
  fieldPanel();
  cats.drawn();
  cabin.drawn();
  title();
};
const { activateProject } = window;
window.activateProject = (...details) => {
  // Eski kayıtta kedi yoktur: standart kedi.
  scene.cat = (details[0] as { cat?: Measures }).cat;
  activateProject(...details);
  cats.sync();
  cabin.opened();
};
/** Kabin sayfasının başlığı: aynı sahne üç adla açılır. Canlıda hangi kediye bakıldığı başlıkta da yazar. */
function title(): void {
  const view = views.current();
  if (view !== 'live' && view !== 'cabin' && view !== 'measure') return;
  el('cabin-title').textContent = view === 'live' ? t('cabin.liveTitle') : view === 'measure' ? t('nav.measure') : t('cabin.title');
  el('cabin-lead').textContent = view === 'live' ? (scene.cat ? t('cabin.liveLeadOwn') : t('cabin.liveLead')) : view === 'measure' ? t('cabin.measureLead') : t('cabin.lead');
}
views.onChange((view) => {
  // İleti yapılan işindir; başka sayfaya taşınmaz.
  for (const id of ['home-notice', 'cat-notice', 'cat-results-notice', 'play-notice', 'notice']) el(id).textContent = '';
  if (view === 'measure') cats.open();
  title();
});
installMapState();
if (!embedded) el('live-toggle').hidden = el('nav-live').hidden = true;
live.onToggle = views.refresh;
live.onState = (state, coils) => {
  home.session(state, coils);
  document.body.dataset.session = state;
  if (arrival.opensLive(state, views.current())) views.go('live');
};
for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, arrival.touched, { capture: true, once: true });

if (embedded) installFrame(channel);
const show = Element.prototype.scrollIntoView;
Element.prototype.scrollIntoView = function scrollIntoView(this: Element, ...where) {
  views.reveal(this);
  show.apply(this, where);
};
if (embedded) {
  installDownloads(channel, (text) => notice(text, true));
  installLinks(channel);
  installBack(channel, views.back);
  channel.request<Record<string, unknown>>({ tur: 'pemf.studio.depo', is: 'oku' }).then((saved) => {
    if (!storage.restore(saved ?? {}).includes('pemf-recent-v2')) return;
    try {
      recent = (JSON.parse(storage.getItem('pemf-recent-v2') as string) as { data: unknown }[]).filter((item) => validProject(item.data));
    } catch {
      return;
    }
    listRecent();
  }, () => {});
}
document.documentElement.classList.add('ready');
scene.fileComing = __UNIT_FIELDS__;
warmUp([...window.catScene!.prepare, () => {
  void loadUnitFields(scene, new URL('.', document.baseURI).href, __UNIT_FIELDS__);
  return true;
}]);
