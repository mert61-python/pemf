// Author: mertaygn, cglrgrkn
/**
 * Pencerenin içeriği (2.4.5 çift basış sınıfı): içerideki basışı işaretler; pencere o basışla kapanınca `useTapGuard.TAP_GUARD_MS` dolana dek
 * son içeriğiyle, soluk ve basış almadan yerinde kalır. Çift basışın ikincisi altındaki sekmeye ya da sayfaya düşmez.
 *
 *   const closing = useClosingWindow(visible);
 *   const turn = useWindowTurn(visible, closing);
 *   Modal `visible={turn.visible} onDismiss={turn.onDismiss}`; içinde sırayla: TapGuardLayer `closing={closing}` · ModalToast · ModalEmergencyStop
 *   `onRequestClose={closing ? undefined : …}`: beklerken Esc / geri tuşu kapatma işini ikinci kez çalıştırmaz.
 *
 * ⚠️ `ModalEmergencyStop` katmanın DIŞINDA durur: ACİL DURDUR bu bekleyişte de basılır ve pencereyi bekletmez.
 */
import { useRef, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { markWindowPress, useHeldAfterPress, useMarkOnClose } from "@/hooks/useTapGuard";

/** Pencere basışla kapandı ve hâlâ yerinde duruyor mu. */
export function useClosingWindow(visible: boolean): boolean {
  useMarkOnClose(visible);
  return useHeldAfterPress(visible || null) === true && !visible;
}

export function TapGuardLayer({ closing, children }: { closing: boolean; children: ReactNode }) {
  const last = useRef(children);
  if (!closing) last.current = children;
  return (
    <View
      style={[s.layer, closing && s.closing]}
      pointerEvents={closing ? "none" : "auto"}
      // Telefon uygulaması dokunma, tarayıcı işaretçi olayı verir. Kaldırma anı da yazılır: uzun basışta süre oradan başlar.
      onTouchStart={markWindowPress}
      onTouchEnd={markWindowPress}
      onPointerDown={markWindowPress}
      onPointerUp={markWindowPress}
    >
      {last.current}
    </View>
  );
}

const s = StyleSheet.create({ layer: { flex: 1 }, closing: { opacity: 0.6 } });
