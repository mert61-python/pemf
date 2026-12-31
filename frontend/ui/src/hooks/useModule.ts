// Author: mertaygn, cglrgrkn
/**
 * Bir modül bu kişide açık mı (2.4.5 · Y821–Y823). KİLİT KAPALI DOĞAR: `AccessProvider` kilit kapalıyken `null` yayar, her modül açıktır ve
 * ekranlar değişmez. Kilidi arayüz HESAPLAMAZ; sunucunun yazdığı kararı taşır.
 *
 * ⚠️ Bilgi gelene dek ve bilgide adı geçmeyen modülde AÇIK varsayılır; bilgi sonradan gelince bağlamı okuyan her yer yeniden çizilir.
 * ⚠️ ACİL DURDUR, süren seans ve geçmiş kayıtlar bu kancaya bağlanmaz.
 */
import { createContext, useContext } from "react";
import type { ModuleId } from "@/config/moduleCatalog";

/** Modül ya da parça neden açık değil (sunucunun `reason` kodları). */
export type LockReason = "clinic_not_licensed" | "user_not_granted" | "expired" | "unknown";
/** Sunucunun ret kodları. Durum kodu: 401 · 403 · 403 · 402 · 402. */
export const ACCESS_CODES = ["sign_in_required", "clinic_inactive", "forbidden", "module_not_licensed", "part_not_licensed"] as const;
export type AccessCode = (typeof ACCESS_CODES)[number];
export interface ModuleLock {
  code: AccessCode;
  /** Yalnız `module_not_licensed` ve `part_not_licensed`te dolu. */
  reason: LockReason | null;
  /** Son gün (yıl-ay-gün) ya da bilinmiyorsa `null`. */
  until: string | null;
}

/** Yalnız KİLİTLİ modüller. `null` = kilit kapalı ya da bilgi henüz gelmedi. */
export const ModuleLocksContext = createContext<Partial<Record<ModuleId, ModuleLock>> | null>(null);

export function useModule(id: ModuleId): { open: boolean; lock: ModuleLock | null } {
  const lock = useContext(ModuleLocksContext)?.[id] ?? null;
  return { open: lock === null, lock };
}
