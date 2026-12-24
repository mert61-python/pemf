// Author: mertaygn, cglrgrkn
/**
 * INC-D-68 (Y703, YÜKSEK — yayını tıkar; sahip "ACİL DURDUR her zaman görünür", Y221; INC-B-23 sınıfı): telefonda (native) RN `Modal` ayrı
 * penceredir ve kabuğun kayan ACİL DURDUR'unu ÖRTER. Hasta sayfası (UX-024), Seans Detayı ve Ayarlar'ın veri taşıma penceresi sürüş
 * sırasında açılabiliyor / açık kalabiliyordu.
 *
 * Kural `usePencereSurusKorumasi` (INC-B-23, KabinServisi) ile AYNI: native'de donanım sürülürken / durumu belirsizken / durdurma teyitsizken
 * pencere ÇİZİLMEZ, açıksa KAPANIR. Web'de pencere açık kalır: kabuğun ACİL DURDUR'u `document.body` portalıyla her Modal'ın üstündedir
 * (D1.E05) ve bu pencerelerin rotalarında (Hastalar · Geçmiş · Ayarlar) gizlenmez — ikinci bir çubuk çizilmez.
 * Kapanış SESSİZ değildir: nedeni tek cümleyle söylenir (dokunuş "çalışmadı" sanılmasın). ACİL DURDUR yolunu hiçbir koşulda kapılamaz.
 *
 * Ölçü burada YENİDEN kurulur (KabinServisi'nden içe alınmaz): o dosya arayüz bileşenlerini (GES, ortak kart, güvenli alan) taşır, ekranların
 * hafif web testleri / paketleri onu yüklemez. İki ölçünün AYRIŞMASINI test önler: `surusteKapananPencereler.INCD68` tüm durum bileşimlerinde eşlik.
 */
import { useEffect } from "react";
import { Platform } from "react-native";
import { useTranslation } from "react-i18next";

import { useLiveData } from "@/context/LiveDataContext";
import { useDonanimCalisiyor } from "@/hooks/useDonanimCalisiyor";
import { useModulSuruyor } from "@/services/moduller";
import { emitToast } from "@/services/toastBridge";

/** Donanım sürülüyor ya da durumu belirsiz — kayan ACİL DURDUR'un görünme koşullarıyla aynı kaynaklar (bobin / seans · STM · modül · teyit, Y227). */
export function useDonanimSuruluyorYaDaBelirsiz(): boolean {
  const { snapshot, donanimBelirsiz } = useLiveData();
  const calisiyor = useDonanimCalisiyor();
  const modul = useModulSuruyor();
  const teyitsiz = snapshot?.estopTeyit?.teyitli === false && snapshot.estopTeyit.calisiyordu !== false;
  return calisiyor || modul || teyitsiz || donanimBelirsiz === true;
}

/** Dönen değer: pencere çizilsin mi (`<Modal visible={…}>`). */
export function useSurusteKapananPencere(visible: boolean, onKapat: () => void): boolean {
  const { t } = useTranslation();
  const surus = useDonanimSuruluyorYaDaBelirsiz();
  const engellendi = visible && surus && Platform.OS !== "web";
  useEffect(() => {
    if (engellendi) onKapat();
  }, [engellendi, onKapat]);
  useEffect(() => {
    if (engellendi) emitToast(t("guvenlik.pencere.surusteKapali"), "info");
  }, [engellendi, t]);
  return visible && !engellendi;
}
