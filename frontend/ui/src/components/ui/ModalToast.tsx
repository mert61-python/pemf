// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-A4 — açık pencerenin üstünde bildirim iletisi. Telefon uygulamasında RN `Modal` ayrı penceredir: uygulama kökünde çizilen ileti
 * onun karartmasının altında kalır. Her pencere (`Modal`) bunu içine koyar; ileti yalnız EN ÜSTTEKİ açık pencerede çizilir (kökteki çizim o sırada
 * yoktur). Web'de çizilmez: `ToastProvider` iletiyi body portalıyla her pencerenin üstüne koyar.
 * ACİL DURDUR çubuğundan ÖNCE konur, çubuk üstte kalır. İleti basış almaz.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Platform } from "react-native";
import { openWindow, useTopWindow } from "@/components/ui/openWindows";

/** Ekrandaki ileti (`ToastProvider` verir). */
export const ToastContentContext = createContext<ReactNode>(null);

export function ModalToast() {
  const content = useContext(ToastContentContext);
  const [id] = useState(() => ({}));
  const top = useTopWindow();
  useEffect(() => openWindow(id), [id]);
  return Platform.OS !== "web" && top === id ? <>{content}</> : null;
}
