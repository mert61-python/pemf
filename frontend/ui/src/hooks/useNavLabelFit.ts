// Author: mertaygn, cglrgrkn
import { useCallback, useEffect, useRef, useState } from "react";
import { type LayoutChangeEvent, Platform, type View } from "react-native";

/** Telefon uygulamasındaki alt sınırla aynı (`ShellNavButton`, `minimumFontScale`). */
export const BAR_MIN_SCALE = 0.7;
/** UX-108: rayda (yan menü) ad en çok bu boya dek küçülür. */
export const RAIL_MIN_FONT = 11;

/**
 * Tarayıcıda telefon alt çubuğunun adları (2.4.5): dar ekranda büyük yazıyla «Ekran», «Fazla» sözcük ortasından bölünüyordu. Adlar en uzun
 * sözcüğünden dar olmaz; hepsi yan yana sığmazsa yazı sığana dek küçülür. En küçük boyda da sığmazsa bölünmeye izin verilir: çubuktan taşan
 * düğmeye basılamaz, bölünen ad okunur. Telefon uygulamasında yazıyı sistem küçültür, burada iş yoktur.
 * Rayda da aynı düzen (2.4.6): menünün eni sabittir, geniş yazı tipinde «Hayvanları / m» oluyordu.
 * `names`: çizilen adlar; değişince (profil, açılan «Daha Fazla») en aynı kaldığı için yerleşim olayı gelmez, ölçüm yine de baştan yapılır.
 * `selected`: seçili öğe; adı kalın yazılır, yani genişler. Değişince yalnız taşma aranır, yazı büyütülmez: menüde gezinirken boy oynamaz.
 */
export function useNavLabelFit<T = View>(names: string, selected: string, minScale = BAR_MIN_SCALE) {
  const bar = useRef<T>(null);
  const width = useRef(0);
  const [fit, setFit] = useState({ scale: 1, whole: true });
  // Çizim bitince ölçülür; taşma yoksa durum değişmez → döngü yok.
  const measure = useCallback(() => {
    requestAnimationFrame(() => {
      const el = bar.current as unknown as HTMLElement | null;
      if (!el) return;
      const [need, have] = [el.scrollWidth, el.clientWidth];
      if (need <= have) return;
      setFit((f) => {
        if (!f.whole) return f; // bu ende karar verildi: iki hâl arasında gidip gelmesin
        const scale = Math.floor(f.scale * (have / need) * 100) / 100;
        return scale >= minScale ? { scale, whole: true } : { scale: 1, whole: false };
      });
    });
  }, [minScale]);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    if (Platform.OS !== "web") return;
    if (e.nativeEvent.layout.width !== width.current) {
      width.current = e.nativeEvent.layout.width; // yeni en: küçültme baştan denenir
      setFit({ scale: 1, whole: true });
    }
    measure();
  }, [measure]);
  useEffect(() => {
    if (!width.current) return; // ilk çizim: ölçümü yerleşim olayı başlatır
    setFit({ scale: 1, whole: true });
    measure();
  }, [names, measure]);
  useEffect(() => { if (width.current) measure(); }, [selected, measure]);
  // Boşluklar yazıyla küçülmez: küçülen yazı da taşabilir, çubuğun kendi eni değişmediği için yeni yerleşim olayı gelmez.
  useEffect(() => { if (fit.scale < 1) measure(); }, [fit, measure]);
  return { bar, onLayout, fit };
}
