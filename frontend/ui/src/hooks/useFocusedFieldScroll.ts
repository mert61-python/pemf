// Author: mertaygn, cglrgrkn
/**
 * Klavye açılınca yazılan kutu, etiketi ve çerçevesiyle birlikte görünür kalır (2.4.5 GE-K1).
 *
 *   const field = useFocusedFieldScroll(visible);
 *   <ScrollView ref={field.ref} {...field.events}>
 *
 * SIRA (SHP-5 dersi): `KeyboardAvoidingView` alt dolgusunu klavye olayından SONRA uygular. Olayda kaydırmak, daralmamış alana göre kaydırmaktır ve
 * kutu yine klavyenin altında kalır. Bu yüzden klavye olayı kaydırmayı yalnız BEKLETİR; iş, kaydırma alanı yeni boyunu alınca yapılır. Boyu
 * değişmezse yedek zamanlayıcı yapar. Android kutunun kendisini görünür alana alır ama çerçevesi ve altındaki uyarı kesik kalıyordu → pay.
 * Web'de klavye olayı yoktur: hiçbir şey bağlanmaz.
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import { Keyboard, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, Platform, type ScrollView, TextInput } from "react-native";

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

/** `covered`: kaydırma alanının altında üstünü örten yüzen çubuğun (ACİL DURDUR) yüksekliği; kutu onun da üstünde kalır. */
export function useFocusedFieldScroll(active: boolean, covered = 0) {
  const ref = useRef<ScrollView>(null);
  const offset = useRef(0);
  const waiting = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const coveredRef = useRef(covered);

  const reveal = useCallback(() => {
    const field = TextInput.State.currentlyFocusedInput();
    const view = ref.current?.getNativeScrollRef();
    if (!field || !view) return;
    view.measureInWindow((_vx, viewY, _vw, viewHeight) => {
      field.measureInWindow((_x, y, _w, height) => {
        const delta = scrollDelta(y - viewY, height, viewHeight - coveredRef.current);
        if (Math.abs(delta) >= 1) ref.current?.scrollTo({ y: Math.max(0, offset.current + delta), animated: true });
      });
    });
  }, []);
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

  const events = useMemo(() => (Platform.OS === "web" ? {} : {
    onLayout: (_e: LayoutChangeEvent) => settle(),
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => { offset.current = e.nativeEvent.contentOffset.y; },
    scrollEventThrottle: 16,
    onFocus: () => { if (Keyboard.isVisible()) wait(NEXT_FIELD_MS); },
  }), [settle, wait]);
  return { ref, events };
}
