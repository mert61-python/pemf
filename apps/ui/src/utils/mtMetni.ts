// Author: mertaygn, cglrgrkn
import { kayitYogunlugu, olculenAlanOrt } from "@/utils/yogunlukGosterimi";

/**
 * UX-026 (Y562) + Y306 sarmalayıcısıydı: tek kaynak (`utils/yogunlukGosterimi`) artık dile göre ondalık yazıyor (INC-D-2) ve reçeteyi
 * yuvarlamıyor (INC-D-12) → bu iki işlev YALNIZ takma ad. ⚠️ Dosya, son çağıranı `TreatmentHistoryScreen` (zinciri D:G5-M → E:G5-H →
 * D:G5b-4b; D:G5-S yazamaz) importu kaldırınca SİLİNİR (D:G5b-4b, [KOORDİNATÖR] K-d29).
 */
export const kayitMtMetni = kayitYogunlugu;
export const olculenMtMetni = olculenAlanOrt;
