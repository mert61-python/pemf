/**
 * Uygulamanın içindeki sayfa (bilgisayarda çerçeve, telefonda WebView) kendi içinde kaymaz: tam boyunu bildirir, uygulamanın tek sayfası kayar.
 * Bu yüzden iletişim kutusu dokunulan yerde açılır ve gösterilecek bölümü (başlık, oyun sahnesi) uygulama ekrana getirir.
 *
 * Yalnız telefonda ayrıca:
 *  - 3B sahnede yatay sürükleme döndürür, dikey sürükleme sayfayı kaydırır; yatay sürükleme sürerken uygulama kaydırmayı bırakır (`dokunus`),
 *  - yazı alanının yerini sayfa söyler (Android; tarayıcı bunu kendisi yapar),
 *  - dosya seçicinin uzantı süzgeci genişler (Android `.nii`, `.nrrd`, `.csv` türlerini tanımaz, dosyalar seçilemez kalırdı).
 */
import type { Channel } from './channel';
import { button } from './dom';
import { t } from './i18n';

const SLOP_PX = 8;
/** Tanınmayan uzantı Android'de `application/octet-stream`dir. Türsüz bırakılırsa seçicide «Kamera» da çıkar. */
const ANY_FILE = 'application/*,text/*';

/** Parmak hareketi sahneyi mi döndürüyor: yatay fark hem eşiği hem dikey farkı aşarsa. */
export const turnsScene = (dx: number, dy: number): boolean => Math.abs(dx) > SLOP_PX && Math.abs(dx) > Math.abs(dy);

/** Klavye açan alan: metin ve sayı kutuları. */
export const typesInto = (target: Pick<Element, 'matches'>): boolean => target.matches('textarea, input:is([type="text"], [type="number"], [type="search"], :not([type]))');

export function installTilt(): void {
  const scene = el<HTMLCanvasElement>('cat-scene');
  const tilt = (key: string) => () => scene.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
  const up = button('↑', tilt('ArrowUp')), down = button('↓', tilt('ArrowDown'));
  up.setAttribute('aria-label', t('scene.tiltUp'));
  down.setAttribute('aria-label', t('scene.tiltDown'));
  el('scene-out').after(up, down);
}

export function installFrame(channel: Channel): void {
  const phone = channel.native;
  document.body.classList.add('framed', ...(phone ? ['phone'] : []));
  const android = phone && /Android/.test(navigator.userAgent);
  for (const input of phone ? document.querySelectorAll('input[type="file"]') : []) {
    if (/image\//.test(input.getAttribute('accept') ?? '')) continue;
    if (android) input.setAttribute('accept', ANY_FILE);
    else input.removeAttribute('accept');
  }
  let start: [number, number] | null = null, held = false;
  const hold = (next: boolean): void => {
    if (!phone || held === next) return;
    held = next;
    channel.send({ tur: 'pemf.studio.dokunus', tut: next });
  };
  const canvases = [el('cat-scene'), el('plot')], stage = el('play-stage');
  document.addEventListener('pointerdown', (event) => {
    document.documentElement.style.setProperty('--touched', `${Math.max(0, event.pageY - 160)}px`);
    const target = event.target as Element;
    start = canvases.some((canvas) => canvas === target) ? [event.clientX, event.clientY] : null;
    if (stage.dataset.state === 'running' && stage.contains(target)) hold(true);
  }, true);
  document.addEventListener('pointermove', (event) => {
    if (start && turnsScene(event.clientX - start[0], event.clientY - start[1])) hold(true);
  }, true);
  for (const name of ['pointerup', 'pointercancel'] as const) {
    document.addEventListener(name, () => {
      start = null;
      hold(false);
    }, true);
  }
  let sent = 0;
  const report = (): void => {
    const height = Math.ceil(document.body.getBoundingClientRect().height);
    if (height === sent) return;
    sent = height;
    channel.send({ tur: 'pemf.studio.sayfa', yukseklik: height });
  };
  new ResizeObserver(report).observe(document.body);
  report();
  // Bir bölümü göstermek de uygulamanın işidir: `scrollIntoView` yalnız yerini söyler. Yazı alanı (Android) klavyenin altında kalmasın diye o da söyler;
  // iPhone alanı kendisi görünür kılar. Yazı alanı adıyla birlikte gösterilir.
  const show = (target: Element, name: Element = target): void => {
    const [box, title] = [target.getBoundingClientRect(), name.getBoundingClientRect()];
    const top = Math.min(box.top, title.top);
    report();
    channel.send({ tur: 'pemf.studio.sayfa', yukseklik: sent, yer: Math.max(0, Math.round(top)), boy: Math.round(Math.max(box.bottom, title.bottom) - top) });
  };
  Element.prototype.scrollIntoView = function scrollIntoView(this: Element) {
    show(this);
  };
  if (android) {
    document.addEventListener('focusin', ({ target }) => {
      if (typesInto(target as Element)) show(target as Element, (target as HTMLInputElement).labels?.[0]);
    });
  }
  // «Oyuna başla» düğmesi kedinin altındadır: süre başlayınca kedi görünür.
  el('play-start').addEventListener('click', () => {
    if (stage.dataset.state === 'running') show(stage);
  });
  // Sayfalar arası geçişte hocanın `scrollTo(0, 0)` çağrısı uygulamanın sayfasını başa götürür (WebView'ın kendisi kaymaz).
  window.scrollTo = (() => channel.send({ tur: 'pemf.studio.sayfa', yukseklik: sent, basa: true })) as typeof window.scrollTo;
}
