/**
 * Sayfalar arası geçiş. Hocanın `setPage`'i durur; kedi sayfası üç bölüme ayrılır (kabin, tek bobinli hesap, kesitler) ve her sayfanın sekmesi, başlığı ve geri
 * dönüşü buradan yönetilir. Hocanın kodu gizli bir bölümü göstermek isterse (`scrollIntoView`) önce o bölüm açılır.
 */
import { button } from './dom';
import { t } from './i18n';
import type { Scene } from './scene';
import { backFrom, currentView, type Section, tabOf, type View } from './view-model';

type Live = { readonly open: boolean; enter(): void; leave(): void };
export type Views = { go(view: View): void; back(): void; current(): View; onChange(listener: (view: View) => void): void; reveal(target: Element): void; refresh(): void };

const SECTIONS: Record<Section, string> = { cabin: 'cabin-view', single: 'single-view', slices: 'slices-view' };

export function installViews(scene: Scene, live: Live): Views {
  let section: Section = 'cabin', shown: View | null = null, measuring = false;
  const listeners: ((view: View) => void)[] = [];
  const current = (): View => currentView({ page: currentPage, coil: activeWorkspace === 'coil', section, live: live.open, measuring });
  scene.visible = () => !el('cat-page').hidden && section === 'cabin';

  const tab = (id: string, label: string, view: View): HTMLButtonElement => Object.assign(button(label, () => go(view), 'nav-button'), { id });
  const back = tab('nav-back', t('nav.back'), 'home');
  back.className = 'nav-back';
  back.addEventListener('click', (event) => {
    event.stopImmediatePropagation();
    goBack();
  }, true);
  const tabs: Partial<Record<View, HTMLElement>> = {
    home: el('nav-home'), live: tab('nav-live', t('nav.live'), 'live'), cabin: el('nav-work'), measure: tab('nav-measure', t('nav.measure'), 'measure'),
    slices: tab('nav-slices', t('nav.slices'), 'slices'), play: el('nav-play'),
  };
  const nav = document.querySelector('.main-nav') as HTMLElement;
  nav.setAttribute('aria-label', t('nav.label'));
  nav.replaceChildren(...Object.values(tabs));
  nav.before(back);

  function sync(): void {
    for (const [name, id] of Object.entries(SECTIONS)) el(id).hidden = name !== section;
    const view = current();
    if (live.open && view !== 'live') {
      live.leave();
      return;
    }
    const chosen = tabOf(view);
    for (const [name, element] of Object.entries(tabs)) {
      if (name === chosen) element.setAttribute('aria-current', 'page');
      else element.removeAttribute('aria-current');
    }
    document.body.dataset.view = view;
    back.hidden = view === 'home';
    back.textContent = view === 'map' ? t('single.back') : t('nav.back');
    if (view === shown) return;
    shown = view;
    for (const listener of listeners) listener(view);
  }

  const { setPage } = window;
  window.setPage = (page) => {
    section = 'cabin';
    setPage(page);
    sync();
  };

  /** Kabin, tek bobinli hesap ve kesitler kedi çalışmasınındır; bobin örneğinden dönünce kedinin ayarı durduğu yerdedir. */
  function openCat(next: Section): void {
    if (activeWorkspace !== 'cat') {
      activeWorkspace = 'cat';
      projectName = el('cat-title').textContent ?? '';
    }
    window.setPage('work');
    if (next === 'cabin') return;
    section = next;
    if (next === 'slices' && el('cat-voxels').hidden) el('cat-voxel-toggle').click();
    sync();
  }

  function go(view: View): void {
    if (view === 'cabin' || view === 'measure') measuring = view === 'measure';
    if (view === 'live') {
      openCat('cabin');
      if (!live.open) live.enter();
    } else if (view === 'cabin' || view === 'measure') {
      if (live.open) live.leave();
      openCat('cabin');
    } else if (view === 'single' || view === 'slices') openCat(view);
    else if (view === 'map') openResults();
    else window.setPage(view);
  }
  const goBack = (): void => go(backFrom(current()));

  // Hocanın kabin sekmesi son çalışma alanını açar (bobin örneğiyse onu, canlıysa canlıyı); sekmenin adı kabindir. Kabin zaten açıldıysa ikinci
  // kez çizilmez.
  el('nav-work').addEventListener('click', () => { if (current() !== 'cabin') go('cabin'); });

  sync();
  return {
    go, back: goBack, current, refresh: sync,
    onChange: (listener) => void listeners.push(listener),
    reveal(target) {
      const found = (Object.keys(SECTIONS) as Section[]).find((name) => el(SECTIONS[name]).contains(target));
      if (found && found !== section) {
        section = found;
        sync();
      }
      for (let box = target.closest('details'); box; box = box.parentElement?.closest('details') ?? null) box.open = true;
    },
  };
}
