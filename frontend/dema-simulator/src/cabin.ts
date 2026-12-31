/**
 * «Kabinde dene»: sahnenin altındaki bobin düğmeleri, bakış ve yatış yeri düğmeleri, sonucu anlatan cümle, geri alma. Ayarın sahibi hocanın
 * sahnesidir: düğmeler onun kutularına basar, değerler onun çiziminden okunur.
 */
import { answerText, beforeText, createHistory, type Readings, refusedText, shares, type Snapshot } from './cabin-model';
import type { CatPanel } from './cat-panel';
import { build, button } from './dom';
import { DIL, t } from './i18n';
import type { Scene } from './scene';

const VIEWS = [
  ['side', { yaw: 0, pitch: 0 }, () => t('cabin.side')], ['top', { yaw: 0, pitch: Math.PI / 2 }, () => t('cabin.top')],
  ['front', { yaw: -Math.PI / 2, pitch: 0 }, () => t('cabin.front')], ['3d', {}, () => t('cabin.first')],
] as const;

const SAVED_MS = 3000;

export function installCabin(scene: Scene, cats: CatPanel): { drawn(): void; opened(): void } {
  const format = new Intl.NumberFormat(DIL, { maximumFractionDigits: 3 }), history = createHistory();
  /** Tablodaki yazımın aynısı: cümledeki sayı tablodakiyle harfi harfine aynıdır. */
  const exact = new Intl.NumberFormat(DIL, { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  const box = (id: string): HTMLElement => el(id);
  const say = (id: string, text: string): void => {
    if (box(id).textContent !== text) box(id).textContent = text;
  };
  const label = (text: string, id: string): HTMLElement => build('span', { className: 'row-label', id, textContent: text });
  const group = (id: string, name: HTMLElement, ...children: Node[]): void => {
    box(id).setAttribute('role', 'group');
    box(id).setAttribute('aria-labelledby', name.id);
    box(id).prepend(name, ...children);
  };

  // Yatış yeri ------------------------------------------------------------------------------------------------------------------------------
  const placement = el<HTMLSelectElement>('cat-placement');
  const place = (value: string, text: string): HTMLButtonElement => button(text, () => {
    placement.value = value;
    placement.dispatchEvent(new Event('change'));
  }, 'choice');
  const places: Record<string, HTMLButtonElement> = { coils: place('coils', t('cabin.placeCoils')), frame: place('frame', t('cabin.placeFrame')) };
  const placeNote = build('p', { id: 'place-note', className: 'muted' });
  group('cabin-place', label(t('cabin.place'), 'place-label'), ...Object.values(places), placeNote);

  // Bakış -----------------------------------------------------------------------------------------------------------------------------------
  const look = (name: string, angle: object): void => {
    const drawing = !window.catScene!.works();
    if (drawing || catView !== '3d') {
      catView = drawing ? name : '3d';
      renderCat();
    }
    if (!drawing) window.catScene!.look(angle);
  };
  group('cabin-views', label(t('cabin.views'), 'views-label'), ...VIEWS.map(([name, angle, text]) => button(text(), () => look(name, angle), 'choice')));
  el('scene-home').remove();

  // Bobin düğmeleri: hocanın tablosundaki kutucukların aynısı ---------------------------------------------------------------------------------
  const rows = [...box('coil-rows').querySelectorAll('tr')];
  const parts = rows.map((row) => {
    const [on, current, phase] = row.querySelectorAll('input');
    return { on, current, phase, name: row.querySelector('[data-name]') as HTMLElement };
  });
  const chips = parts.map(({ on }) => {
    const chip = build('button', { type: 'button', className: 'coil-chip' }, build('b'), build('small'));
    chip.addEventListener('click', () => on.click());
    return chip;
  });
  const help = build('p', { id: 'coils-help', className: 'muted' });
  group('cabin-coils', label(t('cabin.coils'), 'coils-label'), build('div', { className: 'chips' }, ...chips), help);

  // Alınmayan sayı: hocanın kodu eski değeri sessizce geri yazar; neden burada söylenir. ------------------------------------------------------
  const kept = new Map<HTMLInputElement, number>();
  for (const { current, phase } of parts) for (const field of [current, phase]) {
    field.addEventListener('focus', () => kept.set(field, field.valueAsNumber));
    field.addEventListener('input', () => {
      if (field.validity.valid && field.value !== '') kept.set(field, field.valueAsNumber);
      say('cabin-refused', '');
    });
    field.addEventListener('change', () => {
      const text = refusedText(field, kept.get(field) ?? 0, format);
      say('cabin-refused', text);
      field.toggleAttribute('data-refused', text !== '');
    }, true);
  }

  // Geri al, en başa al ---------------------------------------------------------------------------------------------------------------------
  let before: number | null = null, mean: number | null = null, measured = '', told = '';
  const apply = ({ scenario, compare, region }: Snapshot): void => {
    placement.value = scenario.placement;
    el('cat-region').value = region;
    scene.cat = scenario.cat;
    window.catScene!.load(scenario.coils, compare, scenario.lower);
    renderCat();
    cats.sync();
  };
  const undo = button(t('cabin.undo'), () => {
    const last = history.undo();
    if (last) apply(last);
    notice('');
  });
  const reset = button(t('cabin.reset'), () => {
    apply({ scenario: { placement: 'coils', lower: 'ring', coils: parts.map(() => ({ on: true, current: 1, phase: 0 })) }, compare: null, region: '' });
    look('3d', {});
    notice(t('cabin.resetDone'));
  });
  [undo.id, reset.id] = ['cabin-undo', 'cabin-reset'];
  box('cabin-steps').prepend(undo, reset);

  // Kaydedildiği basılan yerde de görünür: ileti sayfanın başındadır.
  const save = el('save-cat'), saveText = save.textContent;
  let back: ReturnType<typeof setTimeout> | undefined;
  save.addEventListener('click', () => {
    if (box('cat-notice').classList.contains('error')) return;
    save.textContent = t('cabin.saved');
    clearTimeout(back);
    back = setTimeout(() => { save.textContent = saveText; }, SAVED_MS);
  });

  /** Çizim bitti: cümle, düğmeler ve tablo çubukları ekrandaki tabloyla aynı değerlerden yazılır. */
  function settle(): void {
    const live = scene.live !== null, state = window.catScene!.state(), compare = window.catScene!.compared();
    // Alanı gösterilemeyen kedide (aralık dışı, sığmıyor) hiçbir sayı söylenmez.
    const readings: Readings = scene.blocked ? new Map() : scene.readings;
    const now = readings.get('')?.[0].mean ?? null, focused = document.activeElement;
    if (!live) {
      const typing = focused instanceof HTMLInputElement && focused.type === 'number' ? focused : null;
      const step = history.commit({ scenario: state, compare, region: el('cat-region').value }, typing), setting = JSON.stringify(state);
      // «Önce» yalnız aynı niceliğin (|E|'de aynı frekansın) iki ayarı arasında söylenir; sayı yazılırken yazmaya başlamadan önceki değerdir.
      const quantity = scene.quantity === 'E' ? `E${scene.frequency}` : 'B';
      if (quantity !== measured) before = null;
      else if (setting !== told && step !== 'typing') before = told ? mean : null;
      [mean, measured, told] = [now, quantity, setting];
    }
    undo.disabled = !history.canUndo;
    for (const [name, choice] of Object.entries(places)) choice.setAttribute('aria-pressed', String(name === placement.value));
    placeNote.textContent = placement.value === 'frame' ? t('cabin.placeFrameNote') : live ? t('live.placement') : '';
    help.textContent = compare ? t('cabin.coilsCompared') : t('cabin.coilsHelp');
    chips.forEach((chip, i) => {
      const [number, spot] = (parts[i].name.textContent ?? '').split(' · '), on = parts[i].on.checked;
      (chip.firstChild as HTMLElement).textContent = number;
      (chip.lastChild as HTMLElement).textContent = spot ?? '';
      chip.setAttribute('aria-pressed', String(on));
      const name = `${t('live.coil')} ${number} · ${spot}`;
      chip.setAttribute('aria-label', on ? t('cabin.coilOn', { name }) : t('cabin.coilOff', { name }));
    });
    const names = Object.fromEntries([...el<HTMLSelectElement>('cat-region').options].map((option) => [option.value, option.text]));
    const answer = answerText(readings, names, scene.unit(), exact, scene.quantity === 'E' ? t('cabin.highestE') : t('cabin.highest'));
    // Kedinin yerini cihaz bilmez: canlıda sonuç, seçili yere bağlı olarak söylenir.
    if (live) say('cabin-answer', now ? `${placement.value === 'frame' ? t('cabin.ifFrame') : t('cabin.ifCoils')} ${answer}` : '');
    // İlk hesap bitene dek de satırın yeri doludur: düğmeler basılırken yerinden oynamaz.
    else say('cabin-answer', answer || (scene.blocked ? '' : t('cabin.wait')));
    const changed = live ? '' : beforeText(before, readings, scene.unit(), exact);
    say('cabin-before', changed || (live || compare || scene.blocked ? '' : t('cabin.hint')));
    box('cabin-before').classList.toggle('changed', changed !== '');
    say('place-label', compare && !live ? t('cabin.placeB') : t('cabin.place'));
    say('cabin-unit', scene.quantity === 'E' ? t('cabin.unitE') : t('cabin.unitB'));
    const share = readings.size ? shares(readings) : new Map<string, number>();
    for (const row of box('region-rows').querySelectorAll('tr')) row.style.setProperty('--share', `${Math.round(100 * (share.get(row.dataset.region ?? '') ?? 0))}%`);
  }
  let asked = false;
  const drawn = (): void => {
    if (asked) return;
    asked = true;
    // Tablo bu çizimin sonunda dolar.
    queueMicrotask(() => {
      asked = false;
      settle();
    });
  };
  drawn();
  return {
    drawn,
    opened() {
      history.clear();
      [before, mean, told] = [null, null, ''];
      say('cabin-refused', '');
      drawn();
    },
  };
}
