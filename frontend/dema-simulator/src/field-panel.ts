/** Sahnenin altındaki satır: |B| / |E| seçimi, |E| için frekans ve değerlerin nereden geldiği (Elmer hesabı ya da formül). */
import { build, button } from './dom';
import { DIL, t } from './i18n';
import type { Quantity, Scene } from './scene';

const DEFAULT_FREQUENCY = 100;

export function sourceText(scene: Pick<Scene, 'method' | 'elmer' | 'frequency' | 'live'>, quantity: Quantity, format: Intl.NumberFormat): string {
  if (scene.method === 'formula') return t('source.formula');
  const cage = scene.elmer?.header.cage ? t('source.cageIn') : t('source.cageOut');
  const parts = [scene.live ? t('source.elmerLive') : t('source.elmer', { frequency: format.format(scene.frequency) }), cage];
  if (quantity === 'E') parts.push(t('source.tissue', { conductivity: format.format(scene.elmer?.header.conductivity ?? 0) }));
  return parts.join(' ');
}

/** |E| neden seçilemiyor: dosya yok ya da alt bobinler SP-FT-180. Seçilebiliyorsa boş. */
export function electricProblem(scene: Pick<Scene, 'method' | 'torus'>): string {
  if (scene.method === 'elmer') return '';
  return scene.torus ? t('source.noElectricTorus') : t('source.noElectricFile');
}

export function installFieldPanel(scene: Scene): () => void {
  const format = new Intl.NumberFormat(DIL, { maximumFractionDigits: 3 });
  const frequencyInput = el('cat-frequency');
  Object.defineProperty(scene, 'frequency', {
    get: () => (frequencyInput.validity.valid && frequencyInput.valueAsNumber > 0 ? frequencyInput.valueAsNumber : DEFAULT_FREQUENCY),
  });
  const choose = (quantity: Quantity) => () => {
    scene.wanted = quantity;
    renderCat();
  };
  const choices = { B: button(t('quantity.B'), choose('B'), ''), E: button(t('quantity.E'), choose('E'), '') };
  const tabs = build('div', { className: 'tabs' }, choices.B, choices.E);
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', t('quantity.label'));
  const frequency = build('input', { type: 'number', min: '1', max: '10000', step: 'any', id: 'field-frequency' });
  const frequencyRow = build('label', { className: 'field-frequency', htmlFor: 'field-frequency' }, t('quantity.frequency'), frequency);
  frequency.addEventListener('input', () => {
    if (!frequency.validity.valid || !frequency.value) return;
    frequencyInput.value = frequency.value;
    frequencyInput.dispatchEvent(new Event('input'));
  });
  const source = build('p', { id: 'field-source', className: 'muted' });
  source.setAttribute('role', 'status');
  const why = build('p', { id: 'field-why', className: 'muted' });
  el('scene-summary').before(build('div', { id: 'field-panel', className: 'field-panel' }, tabs, frequencyRow, source, why));
  const caption = el('scene-summary').querySelector('caption') as HTMLElement, captionB = caption.textContent;
  frequencyInput.addEventListener('input', () => {
    if (scene.method === 'elmer' && !scene.live) renderCat();
  });

  return () => {
    const problem = electricProblem(scene);
    for (const [name, choice] of Object.entries(choices)) choice.setAttribute('aria-pressed', String(name === scene.quantity));
    choices.E.disabled = problem !== '';
    why.textContent = problem;
    source.textContent = sourceText(scene, scene.quantity, format);
    source.dataset.method = scene.method;
    caption.textContent = scene.quantity === 'E' ? t('quantity.captionE') : captionB;
    frequencyRow.hidden = scene.method !== 'elmer' || scene.live !== null;
    if (document.activeElement !== frequency) frequency.value = String(scene.frequency);
  };
}
