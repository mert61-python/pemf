// Author: mertaygn, cglrgrkn
/**
 * Okunamayan liste (2.4.5 #37): bilgisayar geri gelince ekran «yüklenemedi»de kalmaz, kendini yeniler.
 * GEÇ GELEN VERİ: kopukken istenen okumanın reddi bağlantıdan önce de sonra da gelebilir → ikisinin son geleni yeniden okutur. Her kopuş TEK
 * deneme hakkı verir: bağlantı dururken süren hata (sunucunun 503'ü) sonsuz istek üretmez.
 */
import { useEffect, useRef } from "react";
import { useLiveData } from "@/context/LiveDataContext";

export function useRetryOnReconnect(failed: boolean, retry: () => void): void {
  const { wsConnected, gercekWsConnected } = useLiveData();
  const connected = gercekWsConnected ?? wsConnected;
  const armed = useRef(false);
  const latest = useRef(retry);
  latest.current = retry;
  useEffect(() => {
    if (!connected) armed.current = true;
    else if (failed && armed.current) {
      armed.current = false;
      latest.current();
    }
  }, [connected, failed]);
}
