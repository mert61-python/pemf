/**
 * «Hangi kedi?»: standart kedi ya da kedimin ölçüsü. Seçim sahnenin ayarıdır (`scene.cat`): kabin, karşılaştırma, canlı seans, geri alma ve kayıt aynı
 * seçimi kullanır. Sahnenin altındaki satır hangi kediye bakıldığını hep yazar; ölçü doğrulanan aralıkta değilse ya da kedi sığmıyorsa alan hiç gösterilmez.
 */
import { catLine, problemText } from './cat-text';
import { build, button } from './dom';
import { DIL, t } from './i18n';
import { type Measure, type Measures, MEASURES, rangeProblem } from './own-cat';
import type { Scene } from './scene';

/** Yazarken: geçerli ölçü bu kadar beklemeden sonra çizilir; yarım yazılmış olabilecek («3» → «34») aralık dışı sayı daha uzun bekler. */
const TYPING_MS = 250, DOUBT_MS = 1000;

export type CatPanel = { drawn(): void; sync(): void; open(): void; readonly own: boolean };

export function installCatPanel(scene: Scene): CatPanel {
  const box = el<HTMLElement>('cabin-cat'), centimetres = new Intl.NumberFormat(DIL, { maximumFractionDigits: 1 });
  let own = false, timer: ReturnType<typeof setTimeout> | undefined;
  const label = build('span', { className: 'row-label', id: 'cat-label', textContent: t('cat.which') });
  const choices = { standard: button(t('cat.standard'), () => choose(false), 'choice'), own: button(t('cat.own'), () => choose(true), 'choice') };
  const fields = Object.fromEntries(MEASURES.map((name) => {
    const field = build('input', { type: 'number', id: `own-${name}`, min: '0', step: 'any' });
    field.setAttribute('inputmode', 'decimal');
    field.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(apply, rangeProblem(typed()) ? DOUBT_MS : TYPING_MS);
    });
    field.addEventListener('change', apply);
    return [name, field];
  })) as Record<Measure, HTMLInputElement>;
  const names: Record<Measure, string> = { length: t('cat.length'), weight: t('cat.weight'), height: t('cat.height') };
  const units: Record<Measure, string> = { length: 'cm', weight: 'kg', height: 'cm' };
  const form = build('div', { id: 'own-cat', hidden: true },
    build('div', { className: 'own-fields' }, ...MEASURES.map((name) => build('label', { htmlFor: `own-${name}` }, build('span', { textContent: names[name] }), build('span', { className: 'input-unit' }, fields[name], build('span', { textContent: units[name] }))))));
  const how = build('details', { id: 'own-how', hidden: true }, build('summary', { textContent: t('cat.how') }), build('p', { textContent: t('cat.howText') }), build('p', { textContent: t('cat.notText') }));
  const line = build('p', { id: 'cat-line', className: 'muted' }), problem = build('p', { id: 'cat-problem' });
  line.setAttribute('role', 'status');
  problem.setAttribute('role', 'alert');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-labelledby', label.id);
  box.append(label, choices.standard, choices.own, how, form);
  el('cabin-lines').append(line, problem);

  /** Kutudakiler; boş kutu ölçü değildir, sayı olmayan yazı geçersiz ölçüdür. */
  function typed(): Measures {
    const measures: Measures = {};
    for (const name of MEASURES) {
      const field = fields[name];
      if (field.validity.badInput) measures[name] = NaN;
      else if (field.value !== '') measures[name] = Number(field.value);
    }
    return measures;
  }
  function apply(): void {
    clearTimeout(timer);
    const measures = typed(), next = own && Object.keys(measures).length ? measures : undefined;
    // Aynı kedi yeniden çizilmez: zayıf bilgisayarda yarım saniye sürer. (NaN, JSON'da `null`dur: o da bir değişikliktir.)
    const same = JSON.stringify(next) === JSON.stringify(scene.cat);
    scene.cat = next;
    if (!same) renderCat();
    drawn();
  }
  function choose(next: boolean): void {
    own = next;
    apply();
  }
  function drawn(): void {
    form.hidden = how.hidden = !own;
    choices.standard.setAttribute('aria-pressed', String(!own));
    choices.own.setAttribute('aria-pressed', String(own));
    const blocked = scene.blocked ? problemText(scene.blocked) : '';
    document.body.classList.toggle('cat-blocked', blocked !== '');
    if (problem.textContent !== blocked) problem.textContent = blocked;
    const placement = el<HTMLSelectElement>('cat-placement').value === 'frame' ? 'frame' : 'coils', { shift } = scene.cats.place(scene.cat, placement);
    const moved = Math.abs(shift) < 5 ? '' : (shift > 0 ? t('cat.movedForward', { cm: centimetres.format(shift / 10) }) : t('cat.movedBack', { cm: centimetres.format(-shift / 10) }));
    // Karşılaştırmada satır iki yanı da anlatır; saklanan yan ölçülüyse uyarısı şimdiki yan standartken de durur.
    const pinned = scene.live ? undefined : scene.drawing[1], measured = scene.cat ?? pinned?.cat;
    const text = blocked ? '' : [catLine(scene.cat, pinned), measured ? t('cat.model') : '', scene.cat ? moved : own ? t('cat.waiting') : ''].filter(Boolean).join(' ');
    if (line.textContent !== text) line.textContent = text;
  }
  return {
    drawn,
    /** Seçim dışarıdan değişti (geri al, kayıtlı çalışma, iki yanın yer değiştirmesi): kutular sahnenin kedisine uyar. */
    sync(): void {
      clearTimeout(timer);
      own = scene.cat !== undefined;
      if (scene.cat) for (const name of MEASURES) fields[name].value = String(scene.cat[name] ?? '');
      drawn();
    },
    open(): void {
      if (!own) choose(true);
    },
    get own() { return own; },
  };
}
