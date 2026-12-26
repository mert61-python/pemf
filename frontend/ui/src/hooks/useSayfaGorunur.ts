// Author: mertaygn, cglrgrkn
/**
 * DI3 (istem 98) — uygulama ekranı şu an görünür mü: web'de sekme / pencere (`document.visibilityState`), mobilde uygulama ön planda mı
 * (`AppState` arka planda / geçişte değil). Gizlenince dijital ikiz kamera akışı durur. Belge nesnesi olmayan web ortamında (test)
 * görünür sayılır.
 */
import { useEffect, useState } from "react";
import { AppState, Platform } from "react-native";

const GIZLI_DURUMLAR: unknown[] = ["background", "inactive"];
const onPlanda = (durum: unknown) => !GIZLI_DURUMLAR.includes(durum);

function belge(): Document | null {
  return typeof document === "undefined" ? null : document;
}

function simdikiDurum(): boolean {
  if (Platform.OS !== "web") return onPlanda(AppState.currentState);
  const b = belge();
  return b === null || b.visibilityState !== "hidden";
}

export function useSayfaGorunur(): boolean {
  const [gorunur, setGorunur] = useState<boolean>(simdikiDurum);
  useEffect(() => {
    if (Platform.OS !== "web") {
      const abonelik = AppState.addEventListener("change", (s) => setGorunur(onPlanda(s)));
      return () => abonelik.remove();
    }
    const b = belge();
    if (b === null) return undefined;
    const degisti = () => setGorunur(b.visibilityState !== "hidden");
    b.addEventListener("visibilitychange", degisti);
    return () => b.removeEventListener("visibilitychange", degisti);
  }, []);
  return gorunur;
}
