// Author: mertaygn, cglrgrkn
/**
 * Bir modül bu kişide açık mı (2.4.5 · Y821–Y823). KİLİT KAPALI DOĞAR: hak bilgisini veren bir sağlayıcı bugün hiçbir yerde kurulmaz,
 * bu yüzden her modül açıktır ve ekranlar değişmez. Hakkın nereden geleceği `ModuleLocksContext`in arkasındadır.
 *
 * ⚠️ Bilgi gelene dek ve bilgide adı geçmeyen modülde AÇIK varsayılır; bilgi sonradan gelince bağlamı okuyan her yer yeniden çizilir.
 * ⚠️ ACİL DURDUR, süren seans ve geçmiş kayıtlar bu kancaya bağlanmaz.
 */
import { createContext, useContext } from "react";
import type { ModuleId } from "@/config/moduleCatalog";

/** Sunucunun `reason` kodları (`security/module_gate.py`). */
export type LockReason = "satin_alinmadi" | "suresi_bitti" | "okunamadi" | "size_verilmedi";
export interface ModuleLock {
  reason: LockReason;
  /** Son gün (yıl-ay-gün) ya da bilinmiyorsa `null`. */
  until: string | null;
}

/** Yalnız KİLİTLİ modüller. `null` = kilit kapalı ya da bilgi henüz gelmedi. */
export const ModuleLocksContext = createContext<Partial<Record<ModuleId, ModuleLock>> | null>(null);

export function useModule(id: ModuleId): { open: boolean; lock: ModuleLock | null } {
  const lock = useContext(ModuleLocksContext)?.[id] ?? null;
  return { open: lock === null, lock };
}
