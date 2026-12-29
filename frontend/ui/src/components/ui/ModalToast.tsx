// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-A4 — açık pencerenin üstünde bildirim iletisi. Telefon uygulamasında RN `Modal` ayrı penceredir: uygulama kökünde çizilen ileti
 * onun karartmasının altında kalır. Her `<Modal>` bunu içine koyar; ileti yalnız EN ÜSTTEKİ açık pencerede çizilir (kökteki çizim o sırada
 * yoktur). Web'de çizilmez: `ToastProvider` iletiyi body portalıyla her pencerenin üstüne koyar.
 * ACİL DURDUR çubuğundan ÖNCE konur, çubuk üstte kalır. İleti basış almaz.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Platform } from "react-native";

export interface ToastWindows {
  /** Pencere açıldı; dönen işlev kapandığını bildirir. */
  open: (id: object) => () => void;
  /** En üstteki açık pencere. */
  top: object | null;
  content: ReactNode;
}

export const ToastWindowsContext = createContext<ToastWindows | null>(null);

export function ModalToast() {
  const windows = useContext(ToastWindowsContext);
  const [id] = useState(() => ({}));
  const open = windows?.open;
  useEffect(() => (Platform.OS === "web" ? undefined : open?.(id)), [open, id]);
  return windows?.top === id ? <>{windows.content}</> : null;
}
