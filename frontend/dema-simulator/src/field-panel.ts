/** Sahnenin altındaki satır: |B| / |E| seçimi, |E| için frekans ve değerlerin nereden geldiği. */
import { build, button } from './dom';
import { DIL, t } from './i18n';
import type { OwnFields } from './own-fields';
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

/** |E| neden seçilemiyor: alt bobinler SP-FT-180, dosya daha açılıyor ya da yok, ölçülü kedi için sunucu yok. Seçilebiliyorsa boş. */
export function electricProblem(scene: Pick<Scene, 'canSolve' | 'cats' | 'drawing' | 'electric' | 'fileComing' | 'fileFits' | 'torus'>): string {
  if (scene.electric) return '';
  if (scene.torus) return t('source.noElectricTorus');
  // Ölçüsü yazılan kedininki istenince çözülür; standart kedininki pakettedir.
  const keys = scene.drawing.map(({ cat }) => scene.cats.key(cat));
  if (keys.some(Boolean) && !scene.canSolve) return t('own.needsApp');
  if (keys.length && (keys.every(Boolean) || scene.fileFits())) return '';
  return scene.fileComing ? t('source.electricComing') : t('source.noElectricFile');
}

export function installFieldPanel(scene: Scene, own: OwnFields): () => void {
  const format = new Intl.NumberFormat(DIL, { maximumFractionDigits: 3 });
  const frequencyInput = el('cat-frequency');
  Object.defineProperty(scene, 'frequency', {
    get: () => (frequencyInput.validity.valid && frequencyInput.valueAsNumber > 0 ? frequencyInput.valueAsNumber : DEFAULT_FREQUENCY),
  });
  const choose = (quantity: Quantity) => () => {
    scene.wanted = quantity;
    own.retry();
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
  // Ölçülü kedinin hesabı: sürerken yüzde ve vazgeçme, olmadıysa nedeni.
  const ownText = build('span', { id: 'own-status' }), ownBar = build('progress', { max: 100, id: 'own-progress' });
  ownText.setAttribute('role', 'status');
  ownBar.setAttribute('aria-label', t('own.progress'));
  const ownStop = button(t('own.cancel'), () => {
    own.cancel();
    renderCat();
  });
  const ownRun = build('div', { id: 'own-run', hidden: true }, ownText, ownBar, ownStop);
  const why = build('p', { id: 'field-why', className: 'muted' });
  // Kaynağın tamamı kapalı bölümdedir; kabinde ölçülmemiş bobin varken nedeni açıkta yazar.
  const ideal = build('p', { id: 'field-ideal', className: 'muted' });
  el('scene-summary').before(build('div', { id: 'field-panel', className: 'field-panel' }, tabs, frequencyRow, ownRun, source, why, ideal));
  const caption = el('scene-summary').querySelector('caption') as HTMLElement, captionB = caption.textContent;
  frequencyInput.addEventListener('input', () => {
    if (scene.quantity === 'E' && !scene.live) renderCat();
  });

  return () => {
    const problem = electricProblem(scene), solving = problem ? null : own.view();
    ownRun.hidden = !solving;
    ownBar.hidden = ownStop.hidden = solving?.percent == null;
    ownBar.value = solving?.percent ?? 0;
    if (ownText.textContent !== (solving?.text ?? '')) ownText.textContent = solving?.text ?? '';
    for (const [name, choice] of Object.entries(choices)) choice.setAttribute('aria-pressed', String(name === (solving ? 'E' : scene.quantity)));
    choices.E.disabled = problem !== '';
    why.textContent = problem;
    ideal.textContent = scene.torus ? t('source.adjustedTorus') : '';
    const key = scene.cats.key(scene.drawing[0]?.cat), { frequency: hertz, live, quantity, torus } = scene;
    const text = sourceText({ file: quantity === 'E' ? scene.fileFor(key) : scene.file, frequency: hertz, live, quantity, torus }, format);
    source.textContent = key && quantity === 'E' ? `${text} ${t('own.source')}` : text;
    caption.textContent = scene.quantity === 'E' ? t('quantity.captionE') : captionB;
    frequencyRow.hidden = scene.quantity !== 'E' || scene.live !== null;
    if (document.activeElement !== frequency) frequency.value = String(scene.frequency);
  };
}
