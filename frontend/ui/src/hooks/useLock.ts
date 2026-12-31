// Author: mertaygn, cglrgrkn
/** Ekrandaki öğenin kilidi (2.4.5 · Y839). Liste kuran ekranlar kancayı, tek öğe çizenler `ModuleRequired`ı kullanır; ikisi de `lockReason`. */
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useAccess } from "@/context/AccessContext";
import type { AccessRefusal } from "@/services/accessInfo";
import { platformAlert } from "@/services/apiClient";
import { emitToast } from "@/services/toastBridge";
import { lockReason, lockText, type LockAsk } from "@/utils/lockReason";

/** Kilitli öğe: gri + kilit simgesi çizilir, basınca `explain` nedenini söyler. */
export interface LockedItem {
  lock: AccessRefusal;
  /** Simgenin yanındaki kısa söz: "Kilitli". */
  label: string;
  /** Öğenin sesli okunan adı: "Sil, kilitli". */
  named: (name: string) => string;
  /** Neden ve ne yapılacağı. */
  text: string;
  explain: () => void;
}

export function useLock(): (ask: LockAsk) => LockedItem | null {
  const { t } = useTranslation();
  const { view, refresh, refreshIfStale } = useAccess();
  return useCallback((ask) => {
    const lock = lockReason(ask, view);
    if (!lock) return null;
    const text = lockText(t, lock, view);
    const explain = () => {
      if (!emitToast(text, "info")) platformAlert(t("module.lock.label"), text);
      // Yönetici az önce açtıysa ya da internet yeni geldiyse bir sonraki basışta kilit kalkmış olsun.
      if (lock.reason === "unknown") void refresh();
      else refreshIfStale();
    };
    return { lock, label: t("module.lock.label"), named: (ad) => t("module.lock.named", { ad }), text, explain };
  }, [t, view, refresh, refreshIfStale]);
}
