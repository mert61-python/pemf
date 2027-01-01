// Author: mertaygn, cglrgrkn
/**
 * KABİN SERVİSİ (istem 136B G5b-3b, B1 İDEAL — UX-094 · UX-095 · UX1b envanteri "SERVİS EKRANINA 26"): kurulum yapan / teknik destek
 * işleri günlük AI Pro ekranından ÇIKAR, bu pencerede durur — işaret ayrıntısı + "İşaretleri denetle", cetvelle doğrulama, elle (eski)
 * kalibrasyon, "Kalibre etmeden devam et" (KARAR 3: Servis'e taşınır, KALDIRILMAZ), kalibrasyonu taşıma (dışa / içe aktar), kabin kimliği,
 * kamera oynama geçmişi. Yeni ROTA YOK (pencere; kabin kalibrasyonu kartından açılır) · Y190: kamera SEÇİMİ Ayarlar'a girmez (AI Pro'da).
 * İçerik kartın kendisidir (durum, istekler, iletiler kartta — tek kaynak); bu bileşen yalnız pencere kabuğu: başlık, kimin işi, kapat.
 */
import { useEffect, type ReactNode } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";

import { CloseButton } from "@/components/ui/CloseButton";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { useLiveData } from "@/context/LiveDataContext";
import { useDesignStyles } from "@/hooks/useDesign";
import { useHardwareRunning } from "@/hooks/useHardwareRunning";
import { estopTeyitsizMi, useYerelTeyitsiz } from "@/services/estopReasons";
import { useModulSuruyor } from "@/services/modules";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

const IS_WEB = Platform.OS === "web";

/**
 * INC-B-23 (erken inceleme B:G5b-3b GUV-1 · PUI-1 · XS-4, Y660 — YÜKSEK; sahip "ACİL DURDUR her zaman görünür", Y221): Kabin servisi ve
 * Kurulum sihirbazı tam ekran RN Modal'dır; kartın kilidi yalnız AI Pro'nun KENDİ sürüşüne bakıyordu → Manuel / Otomatik / başka istemci /
 * geliştirici modülü sürerken açılıp ACİL DURDUR'u örtüyorlardı. Bu ölçü "donanım sürülüyor ya da durumu belirsiz" demektir — kayan ACİL
 * DURDUR'un (`GlobalEmergencyStop`) görünme koşullarıyla AYNI kaynaklar (bobin / seans · STM belirsizliği · modül sürüşü · teyitsiz durdurma,
 * Y227). YÖNETİMSEL bir yüzeyi kapamak içindir; ACİL DURDUR yolunu hiçbir koşulda kapılamaz.
 */
/**
 * INC-B-31 I18N-1 (Y670): kilidin NEDENİ — dört kol tek cümleyle "önce sürüşü durdurun" diyordu; STM belirsizken ya da durdurma teyit
 * beklerken çare durdurmak DEĞİL. Öncelik: teyitsiz durdurma > STM belirsiz > sürüş (bobin / seans / modül). Kilidin kendisi AYNEN.
 */
export type KabinKilitNedeni = "surus" | "belirsiz" | "teyitsiz" | null;

export function useKabinSurusuNedeni(): KabinKilitNedeni {
  const { snapshot, donanimBelirsiz } = useLiveData();
  const calisiyor = useHardwareRunning();
  // INC-B-30 (Y670): STM belirsizliği UYGULAMA BOYU kilitten (sağlayıcı; AccountMenu / useTeardownGuard ile aynı kaynak). Bileşen başına
  // `useStmUnknown` kilidi bileşenle doğar (`useState(false)`): Manuel sürüşte STM koptuktan SONRA takılan kart belirsizliği görmüyordu.
  const belirsiz = donanimBelirsiz === true;
  const modul = useModulSuruyor();
  const yerelTeyitsiz = useYerelTeyitsiz(); // DA-25: bu istemcideki doğrulanamamış basış — çubuk ekrandayken kilit de durur
  if (estopTeyitsizMi(snapshot ?? {}) || yerelTeyitsiz) return "teyitsiz";
  if (belirsiz) return "belirsiz";
  return calisiyor || modul ? "surus" : null;
}

export function useKabinSurusu(): boolean {
  return useKabinSurusuNedeni() !== null;
}

/**
 * INC-B-23: pencere açıkken donanım sürülmeye başlarsa — WEB: pencere açık kalır (sihirbaz ilerlemesi kaybolmaz), kabuğun ACİL DURDUR
 * çubuğu üstünde durur (GK6 YENİ-A10). TELEFON UYGULAMASI: RN Modal ayrı penceredir → pencere KAPANIR, kabuğun / Kontrol'ün ACİL DURDUR'u
 * görünür kalır. Dönen değer: pencere çizilsin mi.
 */
export function usePencereSurusKorumasi(visible: boolean, onKapat: () => void): boolean {
  const surus = useKabinSurusu();
  const kapat = visible && surus && !IS_WEB;
  useEffect(() => {
    if (kapat) onKapat();
  }, [kapat, onKapat]);
  return visible && !kapat;
}

/** Kabin servisi ve kurulum sihirbazının ortak genişliği: kare ve dört ölçü kutusu yan yana sığar. */
export const CABIN_DIALOG_WIDTH = 720;

/** `notice`: son eylemin sonucu. Kayan içeriğin DIŞINDA durur: en üstteki düğmenin yanıtı pencerenin görünmeyen dibinde kalıyordu (YE-9). */
export function CabinService({ visible, onKapat, notice, children }: {
  visible: boolean; onKapat: () => void; notice?: ReactNode; children: ReactNode;
}) {
  const { t } = useTranslation();
  const acik = usePencereSurusKorumasi(visible, onKapat);
  return (
    <ScrollableModalCard
      visible={acik}
      onRequestClose={onKapat}
      onBackdropPress={onKapat}
      maxWidth={CABIN_DIALOG_WIDTH}
      testID="kabin-servisi"
      scrollBar
      accessibilityLabel={t("ai.kalibrasyon.servis.baslik")}
      header={<CabinDialogHeader title={t("ai.kalibrasyon.servis.baslik")} hint={t("ai.kalibrasyon.servis.kim")} onClose={onKapat} closeTestID="kabin-servisi-kapat" />}
      footer={notice}
    >
      {children}
    </ScrollableModalCard>
  );
}

/** Pencere başı: ad, altında kimin işi / ne kadar sürdüğü, sağda X. */
export function CabinDialogHeader({ title, titleTestID, hint, onClose, closeTestID }: {
  title: string; titleTestID?: string; hint: string; onClose: () => void; closeTestID: string;
}) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.header}>
      <View style={s.headerText}>
        <Text style={s.title} accessibilityRole="header" testID={titleTestID}>{title}</Text>
        <Text style={s.hint}>{hint}</Text>
      </View>
      <CloseButton onPress={onClose} testID={closeTestID} />
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    header: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    headerText: { flex: 1, gap: 2 },
    title: { color: colors.text, fontSize: d.type.section, fontWeight: "700" },
    hint: { color: colors.textSecondary, fontSize: d.type.small },
  });
