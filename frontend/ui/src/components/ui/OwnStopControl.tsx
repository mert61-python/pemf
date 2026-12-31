// Author: mertaygn, cglrgrkn
/**
 * "BU EKRAN KENDİ ACİL DURDURMA DÜĞMESİNİ ÇİZİYOR" — kayan ACİL DURDUR'un gizlenme sinyali (D1.E02 · A-51).
 * =====================================================================================================
 * Sahip kararı A-51: kayan düğme YALNIZ ekran GERÇEKTEN kendi durdurma düğmesini çiziyorsa gizlenir; rota adına göre
 * gizleme KALKTI. Eskiden `AppShell` "control"/"dashboard" rotalarında düğmeyi koşulsuz gizliyordu: ekran hata kartına
 * düşünce (bozuk paket) ya da Ana Ekran'ın kendi düğmesi STM kopunca kaybolunca ekranda durdurma kontrolü kalmıyordu
 * (ölçüldü, İG-6.2).
 *
 * KULLANIM: `<KendiDurdurmaIsareti />` ekranın acil durdurma düğmesinin HEMEN YANINA, AYNI koşulun içine konur — düğme
 * çizilmiyorsa işaret de takılı değildir. Ekran çökerse (ErrorBoundary) işaret sökülür ve kayan düğme geri gelir.
 * ⚠️ Gizleme yalnız FAZLALIĞI giderir (sahip 2026-09-12: "zaten bir sürü var"); hiçbir koşulda erişimi kaldırmaz.
 *
 * UX-098 · Y561 · Y562 karar 6 (istem 136 G1): düğmesi uzun bir sayfanın AŞAĞISINDA olan ekran (Ana Ekran: telefonda 1 034 px'te)
 * işarete `hedef` (düğmenin ref'i) verir → işaret YALNIZ düğme görünür alandayken sayılır; kaydırınca / ölçüm yokken kayan düğme
 * GERİ GELİR. Kabuk kaydırma / içerik / boyut değişiminde `degisti()` ile yeniden ölçtürür. `hedef` verilmezse işaret KOŞULSUZ sayılır
 * (eski davranış) — ⚠️ kaydırılabilen ekranda KULLANILMAZ: Y330 yapışkanlığı YALNIZ web'de (yerelde / APK'da düğme akışla yukarı çıkar),
 * Kontrol de bu yüzden iki düğmesine `hedef` verir (UX-023 · INC-G1-1; dik telefonda kaydırılmış durum kapısı ControlScreen.UX023.estopOnRail).
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { registerOwnStop } from "@/components/ui/ownStops";
import { dugmeAlandaMi, type Olculebilir } from "@/utils/visibleArea";

/** Kabuğun kaydırma alanı + altını örten bant (telefonda alt menü). */
export type GorunurAlan = { alan: Olculebilir; altPay: number };

interface KabukKaydi {
  kaydet: () => () => void;
  abone: (dinleyici: () => void) => () => void;
  alan: () => GorunurAlan;
}

const KayitBaglami = createContext<KabukKaydi | null>(null);

/** Kabuk (AppShell) kullanır: içerikteki takılı işaret sayısını izler. `alanVer` kabuğun görünür alanını döner (UX-098). */
export function useKendiDurdurmaKaydi(alanVer?: () => GorunurAlan): {
  takili: boolean;
  Saglayici: React.FC<{ children: React.ReactNode }>;
  degisti: () => void;
} {
  const [sayi, setSayi] = useState(0);
  const kaydet = useCallback(() => {
    setSayi((n) => n + 1);
    let sokuldu = false;
    return () => {
      if (sokuldu) return;
      sokuldu = true;
      setSayi((n) => Math.max(0, n - 1));
    };
  }, []);
  const [dinleyiciler] = useState(() => new Set<() => void>());
  const abone = useCallback(
    (d: () => void) => {
      dinleyiciler.add(d);
      return () => {
        dinleyiciler.delete(d);
      };
    },
    [dinleyiciler],
  );
  const degisti = useCallback(() => dinleyiciler.forEach((d) => d()), [dinleyiciler]);
  const alanRef = useRef(alanVer);
  alanRef.current = alanVer;
  const alan = useCallback((): GorunurAlan => alanRef.current?.() ?? { alan: null, altPay: 0 }, []);
  const deger = useMemo(() => ({ kaydet, abone, alan }), [kaydet, abone, alan]);
  const Saglayici = useMemo(() => {
    function KendiDurdurmaSaglayici({ children }: { children: React.ReactNode }) {
      return <KayitBaglami.Provider value={deger}>{children}</KayitBaglami.Provider>;
    }
    return KendiDurdurmaSaglayici;
  }, [deger]);
  return { takili: sayi > 0, Saglayici, degisti };
}

/**
 * Ekranın acil durdurma düğmesinin yanına konur; takılı olduğu sürece kayan düğme gizlenir.
 * `hedef` verilirse yalnız düğme görünür alandayken (UX-098). `pinned`: düğme kaydırılan alanın dışında, hep görünür (C15) → görünürlüğü
 * ölçülmez; yeri yine bilinir ki kısa ileti üstüne inmesin.
 */
export function KendiDurdurmaIsareti({ hedef, pinned = false }: { hedef?: React.RefObject<unknown>; pinned?: boolean }): null {
  const kabuk = useContext(KayitBaglami);
  const [gorunur, setGorunur] = useState(!hedef || pinned);
  useEffect(() => {
    if (!hedef || !kabuk || pinned) return undefined;
    const olc = () => {
      const { alan, altPay } = kabuk.alan();
      dugmeAlandaMi(alan, altPay, hedef.current as Olculebilir, setGorunur);
    };
    olc();
    return kabuk.abone(olc);
  }, [hedef, kabuk, pinned]);
  useEffect(() => (kabuk && gorunur ? kabuk.kaydet() : undefined), [kabuk, gorunur]);
  useEffect(() => (hedef ? registerOwnStop(hedef) : undefined), [hedef]);
  return null;
}
