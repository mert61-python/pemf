// Author: mertaygn, cglrgrkn
import { kritikMetin } from "@/i18n/critical";
import type { Hedef } from "@/tutorial/engine";

/** Y832: bilgisayarda seans sürerken ortadaki şerit çizilmez → aynı adım seans kartındaki ACİL DURDUR'u gösterir. */
const stopOf = (strip: string, card: string): Hedef => ({
  ilk: [strip, { ad: () => kritikMetin("guvenlik.acilDurdur.seansKartiEtiketi"), kap: card }],
});
export const HOME_STOP = stopOf("ana-acil-durdur", "ana-seans-karti");
export const CONTROL_STOP = stopOf("kontrol-acil-durdur-tum", "kontrol-seans-karti");
