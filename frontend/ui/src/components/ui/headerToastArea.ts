// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-3 — bilgisayarda bildirim balonunun yeri: üst çubukta yalnız ekranın adının durduğu, DÜĞMESİZ sol blok. Balon üst ortadayken
 * ekranın adını yarıda kesiyor, süren seansın kalan süresinin ve düğmelerin üstüne biniyordu; bloğun tamamı verilince de uzun adın ("Yapay
 * zekâ") sonunu örtüyordu. `ToastProvider` sağlar, kabuk (`AppShell`) ölçüp bildirir; kabuk yokken (giriş, karşılama) ya da telefonda null.
 * Ayrı modül: `lowToastBand` ile aynı neden.
 */
import { createContext } from "react";

/** Ekranın adının bittiği yerden sağdaki düğmelere dek boşluk, pencere köşesine göre (px). `height`: adın satırı; balon bu yükseklikte ortalanır. */
export interface HeaderToastArea { left: number; top: number; width: number; height: number }

export const HeaderToastAreaContext = createContext<((area: HeaderToastArea | null) => void) | null>(null);
