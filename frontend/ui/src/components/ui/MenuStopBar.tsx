// Author: mertaygn, cglrgrkn
/**
 * Y832 (sahip 31-12) · HASTA GÜVENLİĞİ: bilgisayarda seans sürerken ekranın ortasındaki geniş ACİL DURDUR şeridi, seans kartının ve sol menünün
 * altındaki çubuğun ACİL DURDUR'ları ekrandayken çizilmez. Çubuğun çizildiğini düzen adından değil çubuğun kendisinden öğreniriz:
 * `DrawnMark` çubuğun İÇİNDE durur, çubuk kalkınca o da kalkar. Yerleşim etkisi kullanılır: değişiklik aynı karede ekrana yansır.
 */
import { createContext, useContext, useLayoutEffect } from "react";

const MenuStopBarContext = createContext(false);

/** Kabuk verir: sol menünün altındaki çubuk şu an çizili mi. */
export const MenuStopBarProvider = MenuStopBarContext.Provider;

export function DrawnMark({ onChange }: { onChange: (drawn: boolean) => void }): null {
  useLayoutEffect(() => {
    onChange(true);
    return () => onChange(false);
  }, [onChange]);
  return null;
}

/**
 * Ortadaki şerit çizilsin mi. `cardSuffices`: seans kartı bu ekranda çizili ve durumu kuşkusuz (veri doğrulanmış, kart bağlı, durdurma teyitsiz
 * değil). Kart aynı çizimde düşerse şerit de aynı çizimde döner. Kabuk dışında ve masaüstü olmayan düzende her zaman `true`.
 */
export const useMiddleStopNeeded = (cardSuffices: boolean): boolean => !(useContext(MenuStopBarContext) && cardSuffices);
