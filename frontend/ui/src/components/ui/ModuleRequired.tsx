// Author: mertaygn, cglrgrkn
/**
 * Hak isteyen öğenin tek sarmalayıcısı (2.4.5 · Y839): kilidi `lockReason` söyler, öğe onu yalnız çizer.
 *
 *   <ModuleRequired permission="record.delete">{(locked) => <Button label="Sil" locked={locked} … />}</ModuleRequired>
 *
 * ⚠️ ACİL DURDUR, Durdur, süren seans ve süren AI Pro buna SARILMAZ.
 */
import type { ReactNode } from "react";
import { useLock, type LockedItem } from "@/hooks/useLock";
import type { LockAsk } from "@/utils/lockReason";

export function ModuleRequired({ module, part, permission, children }: LockAsk & { children: (locked: LockedItem | null) => ReactNode }) {
  return <>{children(useLock()({ module, part, permission }))}</>;
}
