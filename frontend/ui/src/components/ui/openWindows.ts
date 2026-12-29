// Author: mertaygn, cglrgrkn
/**
 * Açık pencereler ve kabuğun yüzen ACİL DURDUR çubuğunun ekranın altında kapladığı yer.
 * Her `<Modal>` içindeki `ModalToast` kendini buraya yazar. Telefon uygulamasında ileti en üstteki pencerede çizilir (GK6 YENİ-A4); web'de
 * kabuk, pencere açıkken yüzen çubuğu hiç gizlemez, çünkü ekranın kendi düğmesi pencerenin altındadır (GK6 YENİ-A10, Y221).
 */
import { useSyncExternalStore } from "react";

let windows: readonly object[] = [];
let stopSpace = 0;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Pencere açıldı; dönen işlev kapandığını bildirir. */
export function openWindow(id: object): () => void {
  windows = [...windows, id];
  changed();
  return () => {
    windows = windows.filter((w) => w !== id);
    changed();
  };
}

const topWindow = () => windows.at(-1) ?? null;
/** En üstteki açık pencere; hiç yoksa null. */
export const useTopWindow = (): object | null => useSyncExternalStore(subscribe, topWindow, topWindow);

/** Kabuk bildirir (web): yüzen çubuğun üst kenarının pencerenin altına uzaklığı; çubuk çizilmiyorsa ya da menünün altındaysa 0. */
export function setShellStopSpace(space: number): void {
  stopSpace = space;
  changed();
}
const shellStopSpace = () => stopSpace;
export const useShellStopSpace = (): number => useSyncExternalStore(subscribe, shellStopSpace, shellStopSpace);
