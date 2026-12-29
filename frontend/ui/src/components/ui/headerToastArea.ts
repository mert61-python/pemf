// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-3 — bilgisayarda bildirim balonunun yeri: üst çubukta yalnız ekranın adının durduğu, DÜĞMESİZ sol blok. Balon üst ortadayken
 * ekranın adını yarıda kesiyor, süren seansın kalan süresinin ve düğmelerin üstüne biniyordu. `ToastProvider` sağlar, kabuk (`AppShell`)
 * ölçüp bildirir; kabuk yokken (giriş, karşılama) ya da telefonda null. Ayrı modül: `lowToastBand` ile aynı neden.
 */
import { createContext } from "react";

/** Pencere köşesine göre (px). `height`: ekranın adının satırı; balon bu yükseklikte ortalanır. */
export interface HeaderToastArea { left: number; top: number; width: number; height: number }

export const HeaderToastAreaContext = createContext<(area: HeaderToastArea | null) => void>(() => undefined);
