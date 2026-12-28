// Author: mertaygn, cglrgrkn
/**
 * GEÇMİŞ — seanslar ve yapay zekâ sonuçları tek yerde (UX-072). Bu dosya yalnız kabuktur: hangi sekmenin açık olduğunu tutar; sekmeler açık ekranın
 * araç satırında, aramanın solunda durur (`sections`, tasarım s. 35, 40, 143).
 *
 * ⚠️ ERİŞİM burada DEĞİL: sekmeler `config/access` `gecmisSekmeleri(mod)`'dan (TEK KAYNAK) — ev sahibinde YALNIZ yapay zekâ sekmesi (seans / cihaz
 * kaydı SIZMAZ). Tek sekmede sekme satırı çizilmez. Kapı: `screens/__tests__/GecmisScreen.B4.kabuk.test.tsx`.
 * Seçili sekme ekran içi durumdur (rota / sekme değişince sıfırlanır — kalıcı DEĞİL, "profil seçimi kalıcı değil" ilkesi).
 */
import { Suspense, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { ScanSearch, SlidersHorizontal } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { ListSkeleton } from "@/components/ui/ListRow";
import { Page } from "@/components/ui/Page";
import { Panel } from "@/components/ui/Panel";
import { Tabs } from "@/components/ui/Tabs";
import { useUserMode } from "@/context/UserModeContext";
import { useAppNav } from "@/context/AppNavContext";
import { gecmisSekmeleri, type GecmisSekmesi } from "@/config/access";
import { tembelEkranlar } from "@/tembelEkranlar";
import { lazyScreen } from "@/utils/lazyScreen";

// İçerik ekranları TEMBEL (audit B-6.1 — eskiden PemfApp'te; fabrikalar `tembelEkranlar`'da AYNEN).
const TreatmentHistoryScreen = lazyScreen(tembelEkranlar.TreatmentHistoryScreen);
const AiHistoryScreen = lazyScreen(tembelEkranlar.AiHistoryScreen);

export function GecmisScreen() {
  const { t } = useTranslation();
  const { userMode } = useUserMode();
  const sekmeler = gecmisSekmeleri(userMode);
  // INC-A-40 X-2: tek kullanımlık açılış sekmesi isteği (Ana Ekran "Son analizler › Tümü" → Analizler); okunur ve temizlenir.
  const { gecmisIstegiOku, gecmisSekmesiIste } = useAppNav();
  const [secili, setSecili] = useState<GecmisSekmesi | null>(() => gecmisIstegiOku?.() ?? null);
  const [degisti, setDegisti] = useState(false);
  useEffect(() => {
    gecmisSekmesiIste?.(null);
  }, [gecmisSekmesiIste]);
  // Seçim profilin sekmeleri içinde değilse (profil yerinde değişti) ilk sekmeye düşer — erişilemeyen sekme ÇİZİLMEZ.
  const etkin: GecmisSekmesi | undefined = secili && sekmeler.includes(secili) ? secili : sekmeler[0];
  const sekme = {
    seanslar: { label: t("kabuk.gecmis.seanslar"), icon: <SlidersHorizontal /> },
    yapayZeka: { label: userMode === "researcher" ? t("kabuk.gecmis.analizler") : t("kabuk.gecmis.yapayZeka"), icon: <ScanSearch /> },
  };
  const sections = sekmeler.length > 1 && etkin ? (
    <Tabs
      items={sekmeler.map((s) => ({ key: s, ...sekme[s], accessibilityLabel: sekme[s].label, testID: `gecmis-sekme-${s}` }))}
      value={etkin}
      onChange={(s) => { setDegisti(true); setSecili(s); }}
      label={t("kabuk.gecmis.sekmeler")}
      keepFocus={degisti}
      testID="gecmis-sekmeler"
    />
  ) : undefined;

  return (
    <View style={styles.kap} testID="gecmis-ekrani">
      <Suspense
        fallback={
          <Page>
            {sections}
            <Panel flush><ListSkeleton rows={6} label={t("ayarlar.veriTasima.yukleniyor")} /></Panel>
          </Page>
        }
      >
        {etkin === "seanslar" ? <TreatmentHistoryScreen sections={sections} /> : null}
        {etkin === "yapayZeka" ? <AiHistoryScreen sections={sections} /> : null}
      </Suspense>
    </View>
  );
}

const styles = StyleSheet.create({ kap: { flex: 1 } });
