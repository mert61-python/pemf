// Author: mertaygn, cglrgrkn
/**
 * iPhone'da ikinci pencere birincinin kapanışını bekler (2.4.5 #4). iOS aynı anda tek pencere sunar; biri kapanırken istenen ikincisi düşer ve
 * React Native onu yeniden denemez. Menüden seçilen işin penceresi (seans notu, hesap, cihaz eşleştirme) bu yüzden hiç gelmiyordu: menü çift
 * basış koruması için yarım saniye yerinde kalır (`TapGuardLayer`).
 *
 *   const turn = useWindowTurn(visible, closing);
 *   <Modal visible={turn.visible} onDismiss={turn.onDismiss} …>
 *
 * Yalnız KAPANMAKTA olan pencere bekletir, o da en çok `DISMISS_MAX_MS`: kapanış haberi gelmese de hiçbir pencere kilitli kalmaz. Android ve web
 * beklemez. Onay soruları (`platformConfirm`) iPhone'da sistemin kendi uyarı penceresidir, buraya uğramaz.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Platform } from "react-native";

/** Çift basış koruması (500 ms) + kapanış canlandırması, payıyla. */
const DISMISS_MAX_MS = 1200;

const leaving = new Map<object, ReturnType<typeof setTimeout>>();
const waiting = new Set<() => void>();

function left(id: object): void {
  clearTimeout(leaving.get(id));
  if (leaving.delete(id) && leaving.size === 0) waiting.forEach((open) => open());
}

/** Sistemin kendi penceresi de (kamera) sırasını bekler: iPhone'da kapanmakta olan pencere gidince çalışır; öteki yerlerde hemen. */
export function whenWindowsLeft(run: () => void): void {
  if (leaving.size === 0) { run(); return; }
  const once = () => { waiting.delete(once); run(); };
  waiting.add(once);
}

export function useWindowTurn(open: boolean, closing: boolean): { visible: boolean; onDismiss?: () => void } {
  const id = useRef({}).current;
  const ios = Platform.OS === "ios";
  const [given, setGiven] = useState(false);
  const shown = useRef(false);
  shown.current = given;
  const wanted = open || closing;

  useLayoutEffect(() => {
    if (!open || !ios) return undefined;
    if (shown.current) left(id); // koruma sürerken yeniden açıldı: pencere hiç kapanmadı
    return () => { if (shown.current) leaving.set(id, setTimeout(() => left(id), DISMISS_MAX_MS)); };
  }, [open, ios, id]);

  // Karar, aynı çizimde kapanan pencere kendini yazdıktan sonra verilir (ağaçtaki sıra önemsiz).
  useEffect(() => {
    if (!wanted || !ios) return undefined;
    const take = () => { if (leaving.size === 0) setGiven(true); };
    take();
    waiting.add(take);
    return () => { waiting.delete(take); setGiven(false); };
  }, [wanted, ios]);

  return ios ? { visible: wanted && given, onDismiss: () => left(id) } : { visible: wanted };
}
