// Author: mertaygn, cglrgrkn
/**
 * Klavye açılınca yazılan kutu, etiketi ve çerçevesiyle birlikte görünür kalır (2.4.5 GE-K1).
 *
 *   const field = useFocusedFieldScroll(visible);
 *   <ScrollView ref={field.ref} {...field.events}>
 *
 * SIRA (SHP-5 dersi): klavyenin yeri, klavye olayından SONRA açılır. Olayda kaydırmak, daralmamış alana göre kaydırmaktır ve
 * kutu yine klavyenin altında kalır. Bu yüzden klavye olayı kaydırmayı yalnız BEKLETİR; iş, kaydırma alanı yeni boyunu alınca yapılır. Boyu
 * değişmezse yedek zamanlayıcı yapar. Android kutunun kendisini görünür alana alır ama çerçevesi ve altındaki uyarı kesik kalıyordu → pay.
 * Web'de klavye olayı yoktur: hiçbir şey bağlanmaz.
 */
import { type RefObject, useCallback, useEffect, useMemo, useRef } from "react";
import { Keyboard, type LayoutChangeEvent, Platform, type ScrollView, TextInput } from "react-native";

/** Kaydırma alanına verilir; kendi dinleyicisi olan alan ikisini de çağırır. Web'de boştur. */
export interface FieldScrollEvents {
  onLayout?: (e: LayoutChangeEvent) => void;
  onFocus?: () => void;
}

/** Kutunun üstünde etiketi, altında çerçevesi için kalan yer. */
export const LABEL_ROOM = 32;
export const EDGE_ROOM = 16;
/** Kaydırma alanının boyu değişmezse bekleyen kaydırma bu kadar sonra yapılır. */
export const SETTLE_MS = 400;
/** Klavye açıkken başka kutuya geçilince sistemin kendi kaydırması bitsin. */
const NEXT_FIELD_MS = 60;

/** Kaç piksel kaydırmalı (+ aşağı, − yukarı). `top`: kutunun görünür alanın üstünden uzaklığı. Alan dardaysa kutunun kendisi etiketten önce gelir. */
export function scrollDelta(top: number, height: number, view: number): number {
  const below = top + height + EDGE_ROOM - view;
  if (below > 0) return Math.min(below, Math.max(0, top));
  return top < LABEL_ROOM ? Math.max(top - LABEL_ROOM, below) : 0;
}

/** `covered`: kaydırma alanının altında üstünü örten yüzen çubuğun (ACİL DURDUR) yüksekliği; kutu onun da üstünde kalır. `area`: alanın başvurusu çağırandaysa. */
export function useFocusedFieldScroll(active: boolean, covered = 0, area?: RefObject<ScrollView | null>) {
  const own = useRef<ScrollView>(null);
  const ref = area ?? own;
  const waiting = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const coveredRef = useRef(covered);

  const reveal = useCallback(() => {
    const field = TextInput.State.currentlyFocusedInput();
    const view = ref.current?.getNativeScrollRef();
    const content = ref.current?.getInnerViewRef();
    if (!field || !view || !content) return;
    // Kaydırma yeri ölçülür, olaydan izlenmez: Android kısılan SON kaydırma olayını göndermez (INC-G1-4), izlenen yer bayat kalırdı.
    view.measureInWindow((_vx, viewY, _vw, viewHeight) => content.measureInWindow((_cx, contentY) => field.measureInWindow((_x, y, _w, height) => {
      const delta = scrollDelta(y - viewY, height, viewHeight - coveredRef.current);
      if (Math.abs(delta) >= 1) ref.current?.scrollTo({ y: Math.max(0, viewY - contentY + delta), animated: true });
    })));
  }, [ref]);
  const settle = useCallback(() => {
    if (!waiting.current) return;
    waiting.current = false;
    clearTimeout(timer.current);
    reveal();
  }, [reveal]);
  const wait = useCallback((ms: number) => {
    waiting.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(settle, ms);
  }, [settle]);

  useEffect(() => {
    if (!active || Platform.OS === "web") return undefined;
    const shown = Keyboard.addListener("keyboardDidShow", () => wait(SETTLE_MS));
    return () => {
      shown.remove();
      waiting.current = false;
      clearTimeout(timer.current);
    };
  }, [active, wait]);

  // Çubuk yazarken belirirse (seans başladı) kutu yeniden görünür alana alınır.
  useEffect(() => {
    if (coveredRef.current === covered) return;
    coveredRef.current = covered;
    if (Platform.OS !== "web" && Keyboard.isVisible()) wait(NEXT_FIELD_MS);
  }, [covered, wait]);

  const events = useMemo((): FieldScrollEvents => (Platform.OS === "web" ? {} : {
    onLayout: (_e: LayoutChangeEvent) => settle(),
    onFocus: () => { if (Keyboard.isVisible()) wait(NEXT_FIELD_MS); },
  }), [settle, wait]);
  return { ref, events };
}
