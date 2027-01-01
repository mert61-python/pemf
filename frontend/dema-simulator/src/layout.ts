/**
 * Hocanın öğelerini sayfalarımıza yerleştirir. Öğeler ve dinleyicileri hocanındır, yalnız yerleri değişir: burada adı geçen kimlikler kaynağın
 * yeni sürümünde yoksa derleme durur (`tools/patches.ts` → `EXPECTED_IDS`).
 */
import { build } from './dom';
import { t } from './i18n';

type Child = Node | string;
export const head = (title: Child, lead: string, ...actions: Child[]): HTMLElement =>
  build('div', { className: 'page-head' }, build('div', {}, build('h1', {}, title), build('p', { className: 'lead', textContent: lead })), ...(actions.length ? [build('div', { className: 'head-actions' }, ...actions)] : []));
const fold = (id: string, label: string, ...children: Child[]): HTMLDetailsElement => build('details', { id, className: 'fold' }, build('summary', { textContent: label }), ...children);
const find = (selector: string): HTMLElement => document.querySelector(selector) as HTMLElement;
const within = (page: string, selector: string): HTMLElement => el(page).querySelector(selector) as HTMLElement;

/** Kabin: solda hangi kedi, yatış yeri, sahne ve bobin düğmeleri, sağda sonuç, karşılaştırma ve kapalı ileri ayarlar. */
function cabin(): HTMLElement {
  const title = build('span', { id: 'cabin-title', textContent: t('cabin.title') }), page = head(title, t('cabin.lead'), el('live-toggle'));
  (page.querySelector('.lead') as HTMLElement).id = 'cabin-lead';
  const work = el('cat-title');
  work.setAttribute('role', 'none');
  const setting = el('cat-coils'), compare = find('.compare-actions'), frame = find('.scene-check'), drawing = find('.tabs:has([data-cat-view])');
  // Yatış yeri sahnenin üstündeki iki düğmeyle seçilir; hocanın listesi değeri taşımaya devam eder.
  for (const hidden of [el('cat-placement'), find('label[for="cat-placement"]')]) hidden.hidden = true;
  setting.querySelector('h3')?.remove();
  frame.lastChild!.textContent = ` ${t('cabin.cage')}`;
  const answer = build('p', { id: 'cabin-answer' }), refused = build('p', { id: 'cabin-refused' });
  answer.setAttribute('role', 'status');
  refused.setAttribute('role', 'alert');
  const stage = build('section', { className: 'panel cabin-stage' },
    el('live-status'),
    build('div', { id: 'cabin-cat', className: 'cabin-row' }),
    build('div', { id: 'cabin-place', className: 'cabin-row' }),
    within('cat-page', '.plot'),
    build('div', { id: 'cabin-coils', className: 'cabin-row' }),
    answer, build('p', { id: 'cabin-before' }), build('div', { id: 'cabin-lines' }), build('p', { id: 'cabin-meaning', className: 'muted', textContent: t('cabin.meaning') }),
    build('div', { id: 'cabin-views', className: 'cabin-row' }, frame, el('cat-caption')));
  stage.setAttribute('aria-labelledby', 'cabin-title');
  const side = build('section', { className: 'panel cabin-side' },
    el('field-panel'), el('scene-summary'), el('live-panel'),
    build('div', { id: 'cabin-steps', className: 'cabin-row' }, el('save-cat')),
    build('div', { id: 'cabin-compare' }, build('h2', { textContent: t('cabin.compareTitle') }), el('scene-pin-note'), compare),
    fold('cabin-expert', t('cabin.expert'), build('p', { className: 'muted', textContent: t('cabin.expertHelp') }), refused, el('cat-settings'),
      build('div', { className: 'cabin-drawing' }, build('p', { className: 'muted', textContent: t('cabin.drawing') }), drawing)),
    fold('cabin-sources', t('cabin.sources'), build('p', { id: 'cabin-unit' }), build('p', { textContent: t('cabin.scale') }), el('field-source'), build('p', { textContent: t('cabin.corrected') })));
  page.firstElementChild!.append(build('div', { className: 'cabin-open' }, t('cabin.open'), ' ', work));
  const view = build('div', { id: 'cabin-view' }, page, build('div', { className: 'cabin-grid' }, stage, side));
  return view;
}

/** Hocanın tek bobinli Elmer hesabı: ölçü → hesapla → harita. */
function single(): HTMLElement {
  const form = el('cat-field-form'), length = find('label[for="cat-length"]'), unit = el('cat-length').parentElement as HTMLElement;
  const [photos] = form.parentElement!.children, hint = form.querySelector('p') as HTMLElement, legal = find('#cat-drive-settings + p');
  const coil = [find('label[for="cat-coil"]'), el('cat-coil')], step = (title: string, ...children: Child[]) => build('section', { className: 'panel step' }, build('h2', { textContent: title }), ...children);
  const run = [...form.children].slice([...form.children].indexOf(legal) + 1), map = build('p', { id: 'map-state', className: 'muted' });
  const open = el('nav-results');
  open.className = 'quiet';
  form.replaceChildren(
    step(t('single.size'), build('p', { className: 'muted', textContent: t('single.sizeHelp') }), length, unit, el('photo-fit'), fold('single-photo', t('single.photo'), hint, photos)),
    step(t('single.run'), ...run, legal, fold('single-expert', t('single.expert'), ...coil, el('cat-drive-settings'))),
    step(t('single.map'), map, open));
  return build('div', { id: 'single-view', hidden: true }, head(t('single.title'), t('single.lead')), form);
}

function slices(): HTMLElement {
  el('voxel-slice').after(build('p', { id: 'voxel-letters', className: 'muted', textContent: t('slices.letters') }));
  return build('div', { id: 'slices-view', hidden: true }, head(t('slices.title'), t('slices.lead')), el('cat-voxels'));
}

export function installLayout(): void {
  const views = [cabin(), single(), slices()], toggle = el('cat-voxel-toggle'), notice = el('cat-notice');
  toggle.hidden = true;
  el('cat-page').replaceChildren(notice, ...views, toggle);
  el('cat-results-title').textContent = t('single.mapTitle');
  el('work-page').prepend(el('notice'));
  for (const [page, lead] of [['cat-results-page', t('single.mapLead')], ['work-page', t('coil.lead')], ['play-page', t('play.lead')]]) {
    within(page, '.project-heading').after(build('p', { className: 'lead', textContent: lead }));
  }
  const bar = find('.topbar'), files = find('.file-anchor');
  bar.append(files, el('project-file'));
  find('.top-actions:has(#solver)').hidden = true;
  const brand = el('brand-home');
  brand.setAttribute('aria-label', `${t('credit')} · ${t('nav.back')}`);
  el('studio-credit').prepend(brand);
}
