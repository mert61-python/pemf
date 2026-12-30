// Author: mertaygn, cglrgrkn
/**
 * GA (istem 53) A4 — dijital ikiz köprüsü kancası (`services/twinBridge.ts`). `gonder` (çerçeve yüklenince dolu, yeniden yüklemede null)
 * verildikçe 2 Hz `pemf.ikiz.durum`; ikiz `pemf.ikiz.hazir` deyince alan haritasına abone olur ve her yeni haritada `pemf.ikiz.alan`.
 * Çerçeve değişince (yeniden yükleme / dil) `hazir` sıfırlanır → abonelik biter. Gönderim hatası (çerçeve gitmiş) yutulur.
 * DI2 (istem 98 · sözleşme v2): ikiz `hazir`'da `surum: 2` derse sunucunun ikiz yayınına abone olunur (`ikiz_abone`) ve `yetenekler`e göre
 * `pemf.ikiz.geometri` / `sensor` / `hedef` iletilir + bir kez `pemf.ikiz.arsiv` (kimlikli `GET /api/ikiz/arsiv`). v1 ikize v2 GİTMEZ.
 * DI3 (Y436): v2 ikiz `kamera` yeteneğini isterse canlı kabin kamerası `useTwinCamera` ile (Ayarlar anahtarı AÇIKSA; varsayılan KAPALI).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveData } from "@/context/LiveDataContext";
import { useFieldMap } from "@/hooks/useFieldMap";
import { useTwinCamera } from "@/hooks/useTwinCamera";
import { apiGet } from "@/services/apiClient";
import { useStopProofWait, useYerelTeyitsiz } from "@/services/estopReasons";
import {
  DURUM_ARALIK_MS,
  IKIZ_V2,
  V2_SUNUCU_TURLERI,
  VERI_OMRU_MS,
  alanIletisi,
  arsivIletisi,
  durumIletisi,
  hazirBilgisi,
  type HazirBilgisi,
  type IkizYetenegi,
} from "@/services/twinBridge";

const ayniHazir = (a: HazirBilgisi | null, b: HazirBilgisi) =>
  !!a && a.surum === b.surum && a.yetenekler.join(",") === b.yetenekler.join(",");

/** Anlık görüntü şu anı anlatıyor mu; anlatmıyorsa durum gönderilmez ve sayfa 3 sn sonra canlı olmadığını kendisi yazar (sözleşme v1).
 *  Sunucu bağlantısı yokken görüntü bayattır. Soket açık görünürken de veri donabilir (Wi-Fi düştü, bilgisayar uyudu): bobin çalışırken
 *  verinin yaşına da bakılır. Tanıtımda kart örnektir, verinin yaşı ona ait değildir. */
function goruntuTaze({ wsConnected, telemetryStale, tanitimAcik, sonVeriZamani, snapshot }: ReturnType<typeof useLiveData>): boolean {
  if (wsConnected === false || telemetryStale) return false;
  if (tanitimAcik || typeof sonVeriZamani !== "number" || !(snapshot?.coils ?? []).some((c) => c.running)) return true;
  return Date.now() - sonVeriZamani <= VERI_OMRU_MS;
}

/** `yalniz` (Y812, Simülasyon sayfası): sayfa ne isterse istesin bobin durumu dışında yalnız bu yetenekler gider, alan haritası gitmez. */
export function useTwinBridge(gonder: ((metin: string) => void) | null, yalniz?: readonly IkizYetenegi[]): {
  gelen: (veri: unknown) => void;
  hazir: boolean;
  hazirBilgi: HazirBilgisi | null;
} {
  const live = useLiveData();
  const { snapshot, ikizAbone, ikizDinle } = live;
  const liveRef = useRef(live);
  liveRef.current = live;
  // Öteki ekranlarla aynı üç kaynak: sunucunun bildirdiği teyitsizlik, bu cihazdaki basış, beklenen sürede gelmeyen yanıt.
  const yerelTeyitsiz = useYerelTeyitsiz();
  const teyitGecikti = useStopProofWait(snapshot) === "overdue";
  const teyitsizRef = useRef(false);
  teyitsizRef.current = yerelTeyitsiz || teyitGecikti;
  const [hazirBilgi, setHazirBilgi] = useState<HazirBilgisi | null>(null);
  const hazir = hazirBilgi !== null;
  const harita = useFieldMap(!yalniz && hazir && gonder !== null);

  const guvenliGonder = useCallback(
    (o: object) => {
      try {
        gonder?.(JSON.stringify(o));
      } catch {
        /* çerçeve gitmiş / yeniden yükleniyor — sonraki turda yeni çerçeve */
      }
    },
    [gonder],
  );

  useEffect(() => {
    // ⚠️ `hazir` YALNIZ çerçeve giderken (gonder → null: yeniden yükleme / dil) sıfırlanır. İkiz `pemf.ikiz.hazir`i betiği koşarken,
    // çerçevenin `load` olayından ÖNCE gönderir; `gonder` load'dan SONRA dolar → dolarken sıfırlamak el sıkışmayı siliyordu ve ikize
    // alan haritası HİÇ gitmiyordu (kit uçtan uca denemesinde ölçüldü). Eski çerçeveden gelen ileti zaten kaynak denetiminde düşer.
    if (!gonder) {
      setHazirBilgi(null);
      return undefined;
    }
    const durumGonder = () => {
      if (goruntuTaze(liveRef.current)) guvenliGonder(durumIletisi(liveRef.current.snapshot, undefined, teyitsizRef.current));
    };
    durumGonder();
    const id = setInterval(durumGonder, DURUM_ARALIK_MS);
    return () => clearInterval(id);
  }, [gonder, guvenliGonder]);

  useEffect(() => {
    if (hazir && harita) guvenliGonder(alanIletisi(harita));
  }, [hazir, harita, guvenliGonder]);

  // DI2: v2 ikiz — sunucu yayınına abone + yeteneğe göre ilet + bir kez arşiv. Çerçeve / hazır değişince abonelik biter.
  useEffect(() => {
    if (!gonder || !hazirBilgi || hazirBilgi.surum < IKIZ_V2) return undefined;
    const istenen = new Set(hazirBilgi.yetenekler);
    let iptal = false;
    let birak: (() => void) | null = null;
    const canli = Object.values(V2_SUNUCU_TURLERI).some((t) => istenen.has(t.yetenek));
    if (canli && ikizAbone && ikizDinle) {
      birak = ikizDinle((tur, veri) => {
        const t = V2_SUNUCU_TURLERI[tur];
        if (t && istenen.has(t.yetenek)) guvenliGonder(t.yap(veri));
      });
      ikizAbone(true);
    }
    if (istenen.has("arsiv")) {
      void apiGet<unknown>("/ikiz/arsiv", null, { silent: true }).then((v) => {
        if (!iptal && v) guvenliGonder(arsivIletisi(v));
      });
    }
    return () => {
      iptal = true;
      if (birak) {
        birak();
        ikizAbone?.(false);
      }
    };
  }, [gonder, hazirBilgi, ikizAbone, ikizDinle, guvenliGonder]);

  // DI3: kamera akışı — çerçeve yüklü + v2 ikiz `kamera` istedi (anahtar / görünürlük kancanın içinde).
  useTwinCamera(
    gonder !== null && hazirBilgi !== null && hazirBilgi.surum >= IKIZ_V2 && hazirBilgi.yetenekler.includes("kamera"),
    guvenliGonder,
  );

  const gelen = useCallback((veri: unknown) => {
    const istenen = hazirBilgisi(veri);
    if (!istenen) return;
    const b = yalniz ? { ...istenen, yetenekler: istenen.yetenekler.filter((y) => yalniz.includes(y)) } : istenen;
    setHazirBilgi((once) => (ayniHazir(once, b) ? once : b));
  }, [yalniz]);
  return { gelen, hazir, hazirBilgi };
}
