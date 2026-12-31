// Author: mertaygn, cglrgrkn
/**
 * C15 (Y792) · HASTA GÜVENLİĞİ, yalnız Android: ekranın KENDİ ACİL DURDUR düğmesi kaydırılan alanın DIŞINDA, onun hemen üstünde çizilir.
 * Tarayıcıda düğme yapışkandır (`YAPISKAN_ACIL_DURDUR`); Android'de yapışkanlık yoktu, düğme sayfayla kayıyor ve sayfa kayarken yapılan ilk dokunuş
 * düğmeye varmıyordu. Dışarıda durunca dokunuşu kaydırma alanı kesemez, düğme hep görünür. Yeni düğme YOK, basış yolu aynı.
 */
import React, { createContext, useContext, useLayoutEffect, useState, type ReactNode } from "react";
import { Platform } from "react-native";

const PinContext = createContext<((node: ReactNode) => void) | null>(null);
const NodeContext = createContext<ReactNode>(null);

/** Kabuk kullanır: hem yuvayı hem kaydırılan alanı sarar. */
export function PinnedStopProvider({ children }: { children: ReactNode }) {
  const [node, setNode] = useState<ReactNode>(null);
  return (
    <PinContext.Provider value={Platform.OS === "android" ? setNode : null}>
      <NodeContext.Provider value={node}>{children}</NodeContext.Provider>
    </PinContext.Provider>
  );
}

/** Kaydırılan alanın üstündeki yer; ekran düğme vermedikçe hiç yer kaplamaz. */
export function PinnedStopOutlet({ render }: { render: (node: ReactNode) => ReactNode }) {
  const node = useContext(NodeContext);
  return node ? <>{render(node)}</> : null;
}

/** Düğme yuvada mı? Yuvadaki düğme hep görünür → ekran bunu `KendiDurdurmaIsareti`ne `pinned` diye verir (görünürlüğü ölçülmez). */
export const useStopPinned = () => useContext(PinContext) !== null;

/** Ekranın kendi ACİL DURDUR düğmesini sarar. Yuva yoksa (tarayıcı) düğme yerinde çizilir. */
export function PinnedStop({ children }: { children: ReactNode }) {
  const pin = useContext(PinContext);
  useLayoutEffect(() => { pin?.(children); }, [pin, children]);
  useLayoutEffect(() => () => pin?.(null), [pin]);
  return pin ? null : <>{children}</>;
}
