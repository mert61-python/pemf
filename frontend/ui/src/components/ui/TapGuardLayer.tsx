// Author: mertaygn, cglrgrkn
/**
 * Pencerenin içeriği (2.4.5 çift basış sınıfı): içerideki basışı işaretler; pencere o basışla kapanınca `useTapGuard.TAP_GUARD_MS` dolana dek
 * son içeriğiyle, soluk ve basış almadan yerinde kalır. Çift basışın ikincisi altındaki sekmeye ya da sayfaya düşmez. Üstüne başka pencere açıldıysa
 * yerinde kalır ama görünmez: yarım saniye iki başlık ve iki X birden okunuyordu (göz R1).
 *
 *   const closing = useClosingWindow(visible);
 *   const turn = useWindowTurn(visible, closing);
 *   Modal `visible={turn.visible} onDismiss={turn.onDismiss}`; içinde sırayla: TapGuardLayer `closing={closing}` · ModalToast · ModalEmergencyStop
 *   `onRequestClose={closing ? undefined : onBack(…)}`: beklerken Esc / geri tuşu kapatma işini ikinci kez çalıştırmaz.
 *
 * ⚠️ `ModalEmergencyStop` katmanın DIŞINDA durur: ACİL DURDUR bu bekleyişte de basılır ve pencereyi bekletmez.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, StyleSheet, View, type GestureResponderEvent } from "react-native";
import { useTopWindow } from "@/components/ui/openWindows";
import { createWindowTap } from "@/components/ui/stopBehindWindow";
import { markWindowPress, useHeldAfterPress, useMarkOnClose } from "@/hooks/useTapGuard";

/** Pencere basışla kapandı ve hâlâ yerinde duruyor mu. */
export function useClosingWindow(visible: boolean): boolean {
  useMarkOnClose(visible);
  return useHeldAfterPress(visible || null) === true && !visible;
}

/**
 * Telefonun geri tuşu da basıştır: pencere aynı süre yerinde kalır (YT-27). Hemen kalkınca, pencerenin ACİL DURDUR'una o sırada inen parmak altındaki
 * sekmeye düşüyordu (gerçek telefon, T29). Tarayıcıda Esc beklemez.
 */
export const onBack = (close: () => void) => (): void => {
  if (Platform.OS !== "web") markWindowPress();
  close();
};

export function TapGuardLayer({ closing, children }: { closing: boolean; children: ReactNode }) {
  const last = useRef(children);
  const top = useTopWindow();
  const own = useRef(top);
  if (!closing) {
    last.current = children;
    own.current = top;
  }
  const covered = closing && top !== null && top !== own.current;
  const [tap] = useState(createWindowTap);
  useEffect(() => tap.gone, [tap]);
  /** Telefonda arkada görünen ACİL DURDUR'a basış (YT-20); tarayıcıda belge dinlenir (`watchStopsBehindWindows`). */
  const touch = (read: (e: GestureResponderEvent, closing: boolean) => void) => (e: GestureResponderEvent) => {
    if (!closing) markWindowPress();
    if (Platform.OS !== "web") read(e, closing);
  };
  return (
    <View
      style={[s.layer, closing && s.closing, covered && s.covered]}
      // Beklerken içindekiler basış almaz; telefonda katmanın kendisi dokunuşu görür.
      pointerEvents={!closing ? "auto" : Platform.OS === "web" ? "none" : "box-only"}
      // Telefon uygulaması dokunma, tarayıcı işaretçi olayı verir. Kaldırma anı da yazılır: uzun basışta süre oradan başlar.
      onTouchStart={touch(tap.start)}
      onTouchEnd={touch(tap.end)}
      onTouchCancel={tap.cancel}
      onPointerDown={markWindowPress}
      onPointerUp={markWindowPress}
    >
      {last.current}
    </View>
  );
}

const s = StyleSheet.create({ layer: { flex: 1 }, closing: { opacity: 0.6 }, covered: { opacity: 0 } });
