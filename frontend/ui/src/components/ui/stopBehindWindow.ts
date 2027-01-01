// Author: mertaygn, cglrgrkn
/**
 * HASTA GÜVENLİĞİ (YT-20): hangi pencere açık olursa olsun, ekranda GÖRÜNEN ACİL DURDUR'a ilk basış durdurur. Menünün, bildirim panelinin ya da
 * sorunun bütün ekranı kaplayan görünmez katmanı basışı alıyor, yalnız pencere kapanıyor, bobin ikinci basışta duruyordu (karttan ölçüldü).
 *  · Basılan noktada düğmenin üstünde yalnız saydam katman varsa aynı basış düğmenin KENDİSİNE de gider; pencere kendi işini (kapanma) yapar.
 *  · Düğmeyi pencerenin dolu zemini ya da başka bir düğme örtüyorsa, basış bir kartın içinde başladıysa (yazı seçmek) karışmaz. Aranan yalnız ACİL DURDUR'dur: altta kalan başka düğmeye basılmaz.
 *  · Pencere kapanırken içeriği kısa süre soluk durur (`TapGuardLayer`), altındaki düğme seçilir: o sırada da durdurur. Yalnız kartın içine basıp
 *    pencereyi kapatan çift basışın aynı yere düşen ikincisi sayılmaz.
 *  · Kapanmış, yalnız solan pencere (tarayıcıda Esc; 0,25 sn) basışı hâlâ alır ama düğmeyi örtmez (YT-29): yalnız ACİL DURDUR basılır.
 *  · Telefonda pencere parmak kalkmadan sökülürse kalkış bildirilmez: basış sökülürken tamamlanır (YT-27; tarayıcıdaki karşılığı GB-5).
 *  · Tarayıcıda belge dinlenir, katmanın türü fark etmez. Telefon uygulamasında her pencerenin içeriği `TapGuardLayer`ın içindedir, dokunuşu o verir.
 */
import type { GestureResponderEvent } from "react-native";
import { emergencyStopBehind, onWindowContent } from "@/components/ui/secondFingerStop";
import { STOP_LABEL_ID } from "@/components/ui/StopLabel";
import { awaitClick, justPressed, moved, spotOf, swallowLateClick, type Spot } from "@/hooks/useStopPress";

const PICTURES = "img,canvas,video,iframe";

/** Zemini tam dolu mu; karartma (`colors.scrim`) yarı saydamdır. */
function hides(el: Element): boolean {
  const color = getComputedStyle(el).backgroundColor;
  return el.matches(PICTURES) || color.startsWith("rgb(") || /, 1\)$/.test(color);
}

const WINDOW = '[aria-modal="true"]';
/** Öğe, kapanmış ve yalnız solmakta olan bir pencerede mi: react-native-web çıkış canlandırmasında pencereyi basış almaz yapar, `TapGuardLayer` içeride geri açar. */
const fading = (el: Element): boolean => {
  const pane = el.closest(WINDOW);
  return pane !== null && getComputedStyle(pane).pointerEvents === "none";
};

/** Çift basışın ikincisi ilkinden en çok bu kadar uzağa düşer. */
const DOUBLE_TAP = 32;
const near = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y) < DOUBLE_TAP;

/** Noktada görünen ACİL DURDUR: üstünde en çok saydam katman var. `layers`: noktadaki öğeler, üstten alta; kapanmakta olan kart aralarında yoktur. */
function visibleStop(layers: Element[]): HTMLElement | null {
  for (const el of layers) {
    if (fading(el)) continue;
    const button = el.closest<HTMLElement>('[role="button"],button');
    if (button) return button.querySelector(`[data-testid="${STOP_LABEL_ID}"]`) ? button : null;
    if (hides(el)) return null;
  }
  return null;
}

/** Basış dolu bir kutunun (kartın) içinde mi başladı: yazı seçerken fare düğmenin üstünde bırakılabilir, o bir basış değildir. */
function startedOnCard(from: Element | null, stop: Element): boolean {
  if (from && fading(from)) return false;
  for (let el = from; el && !el.contains(stop); el = el.parentElement) if (hides(el)) return true;
  return false;
}

/**
 * Basışın ulaşmadığı ACİL DURDUR. `start`: basışın başladığı öğe (bilinmiyorsa `null`), `hit`: olağan yolun gittiği öğe. Düğmenin üstünde katman
 * yoksa iki hâl ayrılır: basış bir pencerede başlayıp pencere tam o sırada kalktıysa (`click` ortak kaba düşer) iletilir, sayfada yazı seçip fareyi
 * düğmenin üstünde bırakmak iletilmez.
 */
function missedStop(start: Element | null, hit: EventTarget | null, at: Spot): HTMLElement | null {
  const layers = document.elementsFromPoint(at.x, at.y);
  const stop = visibleStop(layers);
  if (!stop || stop.contains(hit as Node)) return null;
  const throughWindow = !stop.contains(layers[0]) || !!start?.closest(WINDOW);
  return throughWindow && !startedOnCard(start, stop) ? stop : null;
}

/** Tarayıcı: uygulamanın kökü bir kez çağırır; dönen işlev dinlemeyi bitirir. */
export function watchStopsBehindWindows(): () => void {
  let sending = false;
  let from: Element | null = null;
  /** Kartın içine son basış: pencereyi kapattıysa aynı yere ikincisi (çift basış) karta aittir. */
  let onCard: { el: Element; at: Spot } | null = null;
  const second = (at: Spot) => onCard !== null && near(onCard.at, at) && getComputedStyle(onCard.el).pointerEvents === "none";
  let finger: { at: Spot; stop: HTMLElement } | null = null;
  const press = (stop: HTMLElement) => {
    sending = true;
    stop.click();
    sending = false;
  };
  const onPointerDown = (e: PointerEvent) => {
    from = e.target as Element;
    if (from.closest(WINDOW) && startedOnCard(from, document.body)) onCard = { el: from, at: spotOf(e) };
  };
  // Fare inerken duran menü kalkarken sökülmüşse (`ActionMenu`) tarayıcı hiç `click` üretmez: beklenir, gelmezse basılır (yalnız sol tuş). Farenin `click`i geç
  // gelmez, yutucu kurulmaz: hemen ardından gelen ikinci basış kaybolmasın. Parmağınkini aşağıdaki dokunma olayları izler.
  const onPointerUp = (e: PointerEvent) => {
    const stop = e.pointerType === "touch" || e.button !== 0 || !from || second(spotOf(e)) ? null : missedStop(from, from, spotOf(e));
    if (stop) awaitClick(spotOf(e), () => press(stop), () => {});
  };
  // `body`de: `awaitClick` belgeyi daha önce dinler, tıklamadan önceki sayıyı o an alır.
  const onClick = (e: MouseEvent) => {
    if (sending || second(spotOf(e))) return;
    const start = from;
    from = null; // başlangıcı bilinmeyen tıklama durdurma yönünde sayılır
    const stop = missedStop(start, e.target, spotOf(e));
    if (stop) press(stop);
  };
  // Savrulan liste varken ilk dokunuş `click` üretmez (`useStopPress`): kıpırdamadan kalkan parmağın `click`i beklenir, gelmezse basılır.
  const onTouchStart = (e: TouchEvent) => {
    const at = spotOf(e.touches[0]);
    const stop = e.touches.length === 1 && !second(at) ? missedStop(e.target as Element, e.target, at) : null;
    finger = stop && { at, stop };
  };
  const onTouchEnd = (e: TouchEvent) => {
    const f = finger;
    finger = null;
    if (!f || moved(f.at, spotOf(e.changedTouches[0]))) return;
    awaitClick(f.at, () => {
      swallowLateClick(f.at);
      press(f.stop);
    }, () => {});
  };
  const onTouchCancel = () => { finger = null; };
  const { body } = document;
  body.addEventListener("pointerdown", onPointerDown, true);
  body.addEventListener("pointerup", onPointerUp, true);
  body.addEventListener("click", onClick, true);
  body.addEventListener("touchstart", onTouchStart, true);
  body.addEventListener("touchend", onTouchEnd, true);
  body.addEventListener("touchcancel", onTouchCancel, true);
  return () => {
    body.removeEventListener("pointerdown", onPointerDown, true);
    body.removeEventListener("pointerup", onPointerUp, true);
    body.removeEventListener("click", onClick, true);
    body.removeEventListener("touchstart", onTouchStart, true);
    body.removeEventListener("touchend", onTouchEnd, true);
    body.removeEventListener("touchcancel", onTouchCancel, true);
  };
}

/** Telefon uygulaması: bir pencerenin dokunuşları (`TapGuardLayer`). */
export function createWindowTap() {
  let tap: Spot | null = null;
  let downAt = -Infinity;
  let onCard: Spot | null = null;
  const spot = ({ nativeEvent: { pageX: x, pageY: y } }: GestureResponderEvent): Spot => ({ x, y });
  return {
    start: (e: GestureResponderEvent, closing: boolean): void => {
      tap = e.nativeEvent.touches.length === 1 ? spot(e) : null;
      downAt = Date.now();
      if (!closing) onCard = onWindowContent(e.target) ? tap : null;
    },
    end: (e: GestureResponderEvent, closing: boolean): void => {
      const from = tap;
      const at = spot(e);
      tap = null;
      if (!from || moved(from, at)) return;
      if (closing ? onCard !== null && near(onCard, at) : onWindowContent(e.target)) return;
      emergencyStopBehind(at.x, at.y)?.press();
    },
    /** Sistem dokunuşu aldı ya da içerideki liste kaydı: basış değildir. */
    cancel: (): void => { tap = null; },
    /** Katman söküldü. Kartın içine inen parmak sayılmaz; eski iniş de sayılmaz (kalkışı hiç bildirilmemiş olabilir). */
    gone: (): void => {
      const at = tap;
      tap = null;
      if (at && justPressed(downAt) && !(onCard && near(onCard, at))) emergencyStopBehind(at.x, at.y)?.press();
    },
  };
}
