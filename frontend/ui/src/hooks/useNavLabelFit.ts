// Author: mertaygn, cglrgrkn
import { useCallback, useEffect, useRef, useState } from "react";
import { type LayoutChangeEvent, Platform, type View } from "react-native";

/** Telefon uygulamasındaki alt sınırla aynı (`ShellNavButton`, `minimumFontScale`). */
const MIN_SCALE = 0.7;

/**
 * Tarayıcıda telefon alt çubuğunun adları (2.4.5): dar ekranda büyük yazıyla «Ekran», «Fazla» sözcük ortasından bölünüyordu. Adlar en uzun
 * sözcüğünden dar olmaz; hepsi yan yana sığmazsa yazı sığana dek küçülür. En küçük boyda da sığmazsa bölünmeye izin verilir: çubuktan taşan
 * düğmeye basılamaz, bölünen ad okunur. Telefon uygulamasında yazıyı sistem küçültür, burada iş yoktur.
 */
export function useNavLabelFit() {
  const bar = useRef<View>(null);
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
        return scale >= MIN_SCALE ? { scale, whole: true } : { scale: 1, whole: false };
      });
    });
  }, []);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    if (Platform.OS !== "web") return;
    if (e.nativeEvent.layout.width !== width.current) {
      width.current = e.nativeEvent.layout.width; // yeni en: küçültme baştan denenir
      setFit({ scale: 1, whole: true });
    }
    measure();
  }, [measure]);
  // Boşluklar yazıyla küçülmez: küçülen yazı da taşabilir, çubuğun kendi eni değişmediği için yeni yerleşim olayı gelmez.
  useEffect(() => { if (fit.scale < 1) measure(); }, [fit, measure]);
  return { bar, onLayout, fit };
}
