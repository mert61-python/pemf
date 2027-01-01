/** Sahnenin altındaki satır: |B| / |E| seçimi, |E| için frekans ve değerlerin nereden geldiği. */
import { build, button } from './dom';
import { DIL, t } from './i18n';
import type { Quantity, Scene } from './scene';

const DEFAULT_FREQUENCY = 100;

/**
 * Yedi dairesel bobinin formülü alan dosyası hazırlanırken Elmer ile denetlendi, değerleri kabin ölçümleriyle ayarlandı (Y816). Torusun
 * formülü denetlenmedi, bobin kabinde ölçülmedi: ideal hesap olduğu yazılır.
 */
export function sourceText({ file, frequency, live, quantity, torus }: Pick<Scene, 'file' | 'frequency' | 'live' | 'quantity' | 'torus'>, format: Intl.NumberFormat): string {
  if (quantity === 'B') {
    const formula = file && !torus ? t('source.formulaChecked') : t('source.formula');
    return `${formula} ${torus ? t('source.adjustedTorus') : t('source.adjusted')}`;
  }
  return t('source.electric', { current: live ? t('source.steepest') : t('source.sine', { frequency: format.format(frequency) }), conductivity: format.format(file!.header.conductivity) });
}

/** |E| neden seçilemiyor: alt bobinler SP-FT-180, dosya daha açılıyor ya da yok. Seçilebiliyorsa boş. */
export function electricProblem(scene: Pick<Scene, 'electric' | 'fileComing' | 'torus'>): string {
  if (scene.electric) return '';
  if (scene.torus) return t('source.noElectricTorus');
  return scene.fileComing ? t('source.electricComing') : t('source.noElectricFile');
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
  // Kaynağın tamamı kapalı bölümdedir; kabinde ölçülmemiş bobin varken nedeni açıkta yazar.
  const ideal = build('p', { id: 'field-ideal', className: 'muted' });
  el('scene-summary').before(build('div', { id: 'field-panel', className: 'field-panel' }, tabs, frequencyRow, source, why, ideal));
  const caption = el('scene-summary').querySelector('caption') as HTMLElement, captionB = caption.textContent;
  frequencyInput.addEventListener('input', () => {
    if (scene.quantity === 'E' && !scene.live) renderCat();
  });

  return () => {
    const problem = electricProblem(scene);
    for (const [name, choice] of Object.entries(choices)) choice.setAttribute('aria-pressed', String(name === scene.quantity));
    choices.E.disabled = problem !== '';
    why.textContent = problem;
    ideal.textContent = scene.torus ? t('source.adjustedTorus') : '';
    source.textContent = sourceText(scene, format);
    caption.textContent = scene.quantity === 'E' ? t('quantity.captionE') : captionB;
    frequencyRow.hidden = scene.quantity !== 'E' || scene.live !== null;
    if (document.activeElement !== frequency) frequency.value = String(scene.frequency);
  };
}
