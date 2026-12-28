// Author: mertaygn, cglrgrkn
/**
 * BLD-9 (Y567 · SHP-22; INC-D-77 (2), D:G6b) — seans sürerken TELEFON cihazla bağlantısını kaybetti / geri kazandı. Kaynak telefonun
 * kendisidir (sunucu bilemez).
 *
 * ⚠️ YALNIZ SEANS İZLEME HİZMETİ ÇALIŞIRKEN (`acik`; DA-30 / BLD-12, INC-D-81 (2)): aşağıdaki "iptal edilir → sessiz" ve "yeniden bağlandı"
 * kolları bağlantının arkadayken döndüğünün buraya ULAŞMASINI ister; yeniden bağlanma JavaScript zamanlayıcısıyla yapılır ve hizmet yokken
 * uygulama arkadayken durur → hizmet yokken yeni alarm kurulmaz (kurulmuş olan yine iptal edilir).
 *
 * ⚠️ 30 SN'Yİ JAVASCRIPT SAYMAZ: Android'de uygulama arkaya geçince `setTimeout` durur, öndeyken de Seans kanalı gösterilmez → JS sayacıyla
 * bu haber HİÇ çıkmıyordu. Haber, uygulama ARKADA ve bağlantı YOKKEN (hangisi sonra olduysa o anda) 30 sn sonrasına telefonun kendi
 * alarmıyla PLANLANIR; bağlantı dönerse ya da uygulama öne gelirse iptal edilir → kısa kopma sessizdir. Haber gösterildikten sonra
 * bağlantı arkadayken dönerse AYNI bildirim "yeniden bağlandı"ya döner.
 *
 * Telefon seansın hâlâ sürdüğünü BİLEMEZ: metin "son bilgiye göre sürüyordu" der; planlanan bitişi 30 sn içinde olan (ya da geçmiş) seans
 * için haber verilmez.
 */
import { useEffect, useRef } from "react";
import type { CihazBildirimi, Ceviri } from "@/services/cihazBildirimi";

export const KOPMA_ESIGI_SN = 30;
export const BAGLANTI_KIMLIGI = "yerel-baglanti";

export interface BaglantiBildirimiGirdisi {
  /** Seans izleme hizmeti şu an çalışıyor mu (`useSessionWatch`). */
  acik: boolean;
  bagli: boolean;
  /** Son gerçek veride seans sürüyor mu. */
  seansSuruyor: boolean;
  /** Seansın planlanan bitişine kalan süre (sn); bilinmiyorsa `null`. */
  kalanSn: number | null;
  onPlanda: boolean;
  t: Ceviri;
  /** Süzgeçlerden geçirip gösterir (`gecikmeSn` verilirse telefonun alarmıyla o kadar sonra); kabul edildiyse `true`. */
  gonder: (b: CihazBildirimi, gecikmeSn?: number) => Promise<boolean>;
  /** Bekleyen alarmı iptal eder, gösterilmiş bildirimi kaldırır. */
  kaldir: (kimlik: string) => Promise<unknown>;
}

export function useBaglantiBildirimi(g: BaglantiBildirimiGirdisi): void {
  const ref = useRef(g);
  ref.current = g;
  /** Bağlıyken bilinen son durum: seans sürüyor muydu, planlanan bitiş (ms). Kopukken gelen veri seansı yalnız BİTİREBİLİR (HTTP yedeği). */
  const son = useRef({ seans: false, bitis: null as number | null });
  if (g.bagli) son.current = { seans: g.seansSuruyor, bitis: g.kalanSn === null ? null : Date.now() + g.kalanSn * 1000 };
  else if (!g.seansSuruyor) son.current.seans = false;
  const plan = useRef<{ an: number; kabul: boolean } | null>(null);
  /** Telefon bildirim işlemleri SIRAYLA: geç biten bir iptal, sonradan kurulan haberi silmesin. */
  const sira = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    const ileti = (anahtar: string): CihazBildirimi => {
      const metin = ref.current.t(anahtar);
      return { kimlik: BAGLANTI_KIMLIGI, tur: "BLD-9", kanal: "seans", mesajlar: { tr: metin, en: metin } };
    };
    const ekle = (is: () => Promise<unknown>) => {
      sira.current = sira.current.then(is).catch((e) => console.warn("bağlantı bildirimi güncellenemedi (zil sürer)", e));
    };
    const p = plan.current;
    if (g.onPlanda || g.bagli) {
      if (!p) return;
      plan.current = null;
      const gosterildi = !g.onPlanda && Date.now() - p.an >= KOPMA_ESIGI_SN * 1000;
      ekle(async () => {
        await ref.current.kaldir(BAGLANTI_KIMLIGI);
        if (gosterildi && p.kabul) await ref.current.gonder(ileti("bildirim.baglanti.dondu"));
      });
      return;
    }
    const { seans, bitis } = son.current;
    if (!g.acik || p || !seans || (bitis !== null && bitis <= Date.now() + KOPMA_ESIGI_SN * 1000)) return;
    const yeni = { an: Date.now(), kabul: false };
    plan.current = yeni;
    ekle(async () => {
      yeni.kabul = await ref.current.gonder(ileti("bildirim.baglanti.koptu"), KOPMA_ESIGI_SN);
    });
  }, [g.bagli, g.onPlanda, g.acik]); // `acik` sonradan gelir: hizmetin başladığı olayı kopmadan sonra ulaşabilir

  // Uygulama kapatılıp yeniden açıldıysa önceki çalışmadan kalan alarm / haber artık doğru değildir.
  useEffect(() => {
    sira.current = sira.current.then(() => ref.current.kaldir(BAGLANTI_KIMLIGI)).catch(() => undefined);
  }, []);
}
