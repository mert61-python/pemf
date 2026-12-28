// Author: mertaygn, cglrgrkn
import { useEffect, useState } from "react";
import { apiGet } from "@/services/apiClient";

/**
 * Araştırma modüllerinin kilidi üründe gerçekten uygulanıyor mu (DS-11 · BG63; sunucu `/api/system/info` `moduleLockEnforced`).
 *
 * Yanıt gelene dek ve alanı göndermeyen eski sunucuda `false`: açılan bir modüle "Kilitli" yazılmaz. `needed` false iken (eklenti var ya da
 * hak henüz bilinmiyor) sorulmaz.
 */
export function useModuleLockEnforced(needed: boolean): boolean {
  const [enforced, setEnforced] = useState(false);
  useEffect(() => {
    if (!needed) return;
    let alive = true;
    void apiGet<{ moduleLockEnforced?: boolean } | null>("/system/info", null, { silent: true }).then((info) => {
      if (alive) setEnforced(info?.moduleLockEnforced === true);
    });
    return () => { alive = false; };
  }, [needed]);
  return enforced;
}
