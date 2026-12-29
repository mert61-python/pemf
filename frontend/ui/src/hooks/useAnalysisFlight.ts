// Author: mertaygn, cglrgrkn
/**
 * Uçuştaki değerlendirme (BG38, DA-16): ekrandan bağımsız sürer.
 *
 * Değerlendirme sürerken başka ekrana geçilince kart kapanıyor, dönünce ne "sürüyor" ne sonuç görünüyordu; yeniden basınca aynı görüntü
 * için ikinci kayıt açılıyordu. Uçuş artık bellekte (`ucuslar`) durur: dönen ekran ona yeniden bağlanır, gerçek süreyi gösterir,
 * bitmişse sonucu alır. Hasta / profil değişince bağ koparılır (`ucuslariUnut`); uçuş yine biter ve BAŞLADIĞI hastaya yazılır (Y87).
 * `birak` (INC-B-29) uçuşu iptal eder: yanıtı ne ekrana ne kayda gider — `is` bunu verilen sinyalden okur.
 */
import { useEffect, useRef, useState } from "react";
import { closeAnalysisError } from "@/services/toastBridge";

interface Ucus<S> { bas: number; iptal: AbortController; son: Promise<S> }

const ucuslar = new Map<string, Ucus<any>>();
/** Hasta / profil değişti: süren değerlendirmeler yeni ekrana BAĞLANMAZ (iptal edilmez, kaydı başladığı hastaya yazılır). */
export const ucuslariUnut = (): void => ucuslar.clear();
/** Süren ya da bitip henüz GÖSTERİLMEMİŞ değerlendirme var mı (dönen ekran o modülü açık getirir). */
export const ucusVar = (anahtar: string): boolean => ucuslar.has(anahtar);

export function useAnalysisFlight<S>(anahtar: string, bitti: (sonuc: S) => void) {
  const [ucus, setUcus] = useState<Ucus<S> | null>(() => ucuslar.get(anahtar) ?? null);
  const son = useRef(bitti);
  useEffect(() => { son.current = bitti; });

  useEffect(() => {
    if (!ucus) return;
    let ayrildi = false; // ekran kapandı ya da yeni uçuş başladı → sonuç bu çizime yazılmaz (bellekte bekler)
    void ucus.son.then((sonuc) => {
      if (ayrildi) return;
      ucuslar.delete(anahtar);
      setUcus(null);
      son.current(sonuc);
    });
    return () => { ayrildi = true; };
  }, [ucus, anahtar]);

  const birak = () => {
    ucus?.iptal.abort();
    ucuslar.delete(anahtar);
    setUcus(null);
  };
  return {
    /** Başlangıç anı (sürmüyorsa null). */
    bas: ucus ? ucus.bas : null,
    baslat: (is: (sinyal: AbortSignal) => Promise<S>) => {
      birak();
      closeAnalysisError();
      const iptal = new AbortController();
      const yeni: Ucus<S> = { bas: Date.now(), iptal, son: is(iptal.signal) };
      ucuslar.set(anahtar, yeni);
      setUcus(yeni);
    },
    birak,
  };
}
