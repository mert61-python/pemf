// Author: mertaygn, cglrgrkn
/**
 * DI3 (istem 98 · Y436 "ayarla açılan") — dijital ikize CANLI KABİN KAMERASI (sözleşme v2 §9 `pemf.ikiz.kamera`).
 * Akış YALNIZ şu dördü birlikteyken: ikiz v2 `hazir`'da `kamera` yeteneğini istedi (`istendi`) · Ayarlar'daki anahtar AÇIK (varsayılan
 * KAPALI) · Simülasyon sekmesi açık (kanca o ekranda yaşar) · ekran görünür. O zaman uygulama KENDİ yetkisiyle kimlikli
 * `POST /api/ikiz/kamera/baslat` → `KAMERA_ARALIK_MS`'de bir `GET /api/ikiz/kamera/kare` → `pemf.ikiz.kamera` (beyaz liste). Biri
 * düşünce istek durur, `POST /api/ikiz/kamera/durdur` (oturumu yalnız ikiz tutuyorsa kamera kapanır) ve ikize son ileti `durum: "kapali"`
 * (çerçeve gittiyse ileti yok). Anahtar kapalıyken HİÇ istek atılmaz. Kare yalnız bellekte geçer — kayıt yok.
 */
import { useEffect, useState } from "react";
import { apiGet, apiPost } from "@/services/apiClient";
import { kameraDurumu, kameraIletisi } from "@/services/ikizKoprusu";
import { ikizKameraAyarinaAbone, ikizKameraAyariOku } from "@/services/ikizKameraAyari";
import { useSayfaGorunur } from "@/hooks/useSayfaGorunur";

/** Sözleşme v2 §9: 2–5 kare/sn → ~3 Hz (saha bilgisayarı LattePanda; istekler üst üste binmez — yanıt gelince sonraki). */
export const KAMERA_ARALIK_MS = 333;
/** Sunucu oturumu kapanmışsa ("kapali" — ör. petri önizlemesi kamerayı bıraktı) yeniden başlatma en sık bu aralıkla. */
export const KAMERA_YENIDEN_BASLAT_MS = 2000;
const SESSIZ = { silent: true };

export function useIkizKamerasi(istendi: boolean, ikizeGonder: (ileti: object) => void): void {
  const [acik, setAcik] = useState<boolean | null>(null);
  const gorunur = useSayfaGorunur();

  useEffect(() => {
    if (!istendi) return undefined;
    let canli = true;
    void ikizKameraAyariOku().then((v) => {
      if (canli) setAcik(v);
    });
    const birak = ikizKameraAyarinaAbone(setAcik);
    return () => {
      canli = false;
      birak();
    };
  }, [istendi]);

  useEffect(() => {
    if (!istendi || acik === null) return undefined;
    if (!acik || !gorunur) {
      ikizeGonder(kameraIletisi({ durum: "kapali" }));
      return undefined;
    }
    let iptal = false;
    let zamanlayici: ReturnType<typeof setTimeout> | undefined;
    let sonBaslatma = 0;
    const durdur = () => void apiPost<unknown>("/ikiz/kamera/durdur", {}, null, SESSIZ);
    const baslat = async () => {
      sonBaslatma = Date.now();
      const r = await apiPost<unknown>("/ikiz/kamera/baslat", {}, null, SESSIZ);
      if (iptal) {
        durdur(); // yanıt gelmeden akış bitti — sunucu bu arada açtıysa ikiz tüketicisi bırakılır
        return;
      }
      if (kameraDurumu(r) !== "tamam") ikizeGonder(kameraIletisi(r ?? { durum: "hata" }));
    };
    const tur = async () => {
      const v = await apiGet<unknown>("/ikiz/kamera/kare", null, SESSIZ);
      if (iptal) return;
      if (kameraDurumu(v) !== "kapali") ikizeGonder(kameraIletisi(v ?? { durum: "hata" }));
      else if (Date.now() - sonBaslatma >= KAMERA_YENIDEN_BASLAT_MS) await baslat();
      if (!iptal) zamanlayici = setTimeout(() => void tur(), KAMERA_ARALIK_MS);
    };
    void baslat().then(() => {
      if (!iptal) void tur();
    });
    return () => {
      iptal = true;
      clearTimeout(zamanlayici);
      durdur();
    };
  }, [istendi, acik, gorunur, ikizeGonder]);
}
