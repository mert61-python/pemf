// Author: mertaygn, cglrgrkn
/**
 * Kilitli ekrana DOĞRUDAN gidilmez (2.4.5 · Y839): menü satırı kilidi kendi söyler; bildirim, ekranlar arası bağlantı ve geri tuşu buradan
 * geçer. İstenen ekran kapalıysa açık olan ekranda kalınır ve nedeni söylenir. Hak bilgisi ekran AÇILDIKTAN sonra gelip onu kapatırsa profilin
 * açılış ekranına dönülür.
 */
import { useEffect, useRef } from "react";
import { MODULE_OF_ROUTE } from "@/config/moduleCatalog";
import { useLock } from "@/hooks/useLock";
import type { RouteKey } from "@/types/domain";

/** `asked`: istenen ekran (`null` = açılış ekranı). `settle`: kapalı istek unutulur, gösterilen ekran asıl seçim olur. Dönen: çizilecek ekran. */
export function useOpenRoute(asked: RouteKey | null, settle: (route: RouteKey | null) => void): RouteKey | null {
  const lockOf = useLock();
  const module = asked ? MODULE_OF_ROUTE[asked] : undefined;
  const locked = module ? lockOf({ module }) : null;
  const lastOpen = useRef<RouteKey | null>(null);
  const shown = locked ? (lastOpen.current === asked ? null : lastOpen.current) : asked;
  useEffect(() => { lastOpen.current = shown; }, [shown]);
  useEffect(() => {
    if (!locked) return;
    locked.explain();
    settle(shown);
  }, [locked, settle, shown]);
  return shown;
}
