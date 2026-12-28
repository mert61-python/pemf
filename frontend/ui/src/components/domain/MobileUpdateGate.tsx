// Author: mertaygn, cglrgrkn
/**
 * MOBİL AÇILIŞ KAPISI (2026-08-16 sahip isteği: "mobil uygulamada da aynısını istiyorum —
 * önce güncelleme kontrolü, sonra açılış ve kullanım").
 *
 * Masaüstü client'ta 1.9.30 ile "Başlat" düğmesi güncelleme kontrolü bitmeden çıkmıyor. Mobilde
 * karşılığı YOKTU: uygulama anında açılıyor, güncelleme ancak içerideki bantla — kullanıcı fark
 * ederse — görülüyordu. Bu kapı kontrolü açılışın ÖNÜNE alır.
 *
 * ⚠️ MOBİLDE GÜNCELLEME ZORUNLU KILINAMAZ — masaüstünden ayrılan TEK nokta budur ve kasıtlıdır.
 * Masaüstünde kurulumu client'ın kendisi yapar, sonra düğmeyi açar. Android'de kurulumu İŞLETİM
 * SİSTEMİ sorar; kullanıcı reddedebilir, "bilinmeyen kaynak" izni hiç verilmemiş olabilir ya da
 * kurumsal profil bunu yasaklamış olabilir. Zorunlu tutmak, tıbbi bir cihazın uzaktan kumandasını
 * KALICI OLARAK kilitlemek demekti. Bu yüzden güncelleme ekranında HER ZAMAN "Şimdilik devam et"
 * vardır — kapı bir hız kesici, kilit değil.
 *
 * ⚠️ HASTA GÜVENLİĞİ — kapı yalnız SOĞUK AÇILIŞTA çalışır; seans izlenirken uygulama zaten
 * açıktır. Yine de cihazda seans SÜRÜYOR olabilir ve operatör telefonu ACİL DURDUR için açıyor
 * olabilir. Bu yüzden içeri giren yol hiçbir koşulda tıkanmaz:
 *   * kontrol {@link KONTROL_ZAMAN_ASIMI_MS} ile sınırlı,
 *   * {@link ATLA_GORUNME_MS} sonra "Atla" çıkar,
 *   * ağ/manifest hatası ve Android DIŞI platformlar kapıyı hiç kapatmaz,
 *   * güncelleme ekranında "Şimdilik devam et" indirme sürerken de durur.
 * Atlanan kontrol kaybolmaz: `MobileUpdateBanner` içeride aynı güncellemeyi yakalar.
 *
 * ⚠️ GEÇ GELEN SONUÇ EKRANI GERİ ALMAZ. Kapı bir kez açıldıktan sonra (zaman aşımı ya da "Atla")
 * kontrol tamamlansa bile güncelleme ekranına DÖNÜLMEZ. Masaüstünde düzeltilen asıl arıza tam
 * olarak buydu: kullanıcı tam dokunacakken ekranın altından kayması.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Download } from "lucide-react-native";

import { Button } from "@/components/ui/Button";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";
import { Panel } from "@/components/ui/Panel";
import { LiveDataProvider } from "@/context/LiveDataContext";
import { useApkGuncelleme } from "@/hooks/useApkGuncelleme";
import { guncellemeVarMi, guncellemeyiAtla, kurulumunuErtele, surumNotu, type MobilSurum } from "@/services/mobileUpdate";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { useTranslation } from "react-i18next";

/** Uygulama ikonu — AuthScreen/AppShell ile AYNI kaynak (tek görsel kimlik). */
const LOGO = require("../../../assets/icon.png");

/**
 * Kontrolün üst sınırı. ÖLÇÜM (2026-08-16, sabit hat): manifest 5.098 B, 1 yönlendirme, 2 TLS
 * el sıkışması → 0,63 / 0,63 / 0,75 / 0,90 / 0,99 s. Mobil şebekede bunun birkaç katı olabilir;
 * 7 s ölçülen en kötünün ~7 katı. Aşılırsa kapı AÇILIR — kontrol arka planda sürer ve sonucu
 * uygulama içindeki bant gösterir, yani bekleyerek kazanılacak bir şey kalmaz.
 */
export const KONTROL_ZAMAN_ASIMI_MS = 7000;

/**
 * "Atla"nın görünme anı. Normal kontrol ölçüme göre ≤1 s'de biter → sıradan kullanıcı bu
 * düğmeyi HİÇ görmez. Acelesi olan (ör. seansı durdurmak isteyen operatör) en geç 2,5 saniyede
 * içeri girebilir.
 */
export const ATLA_GORUNME_MS = 2500;

type Durum = "kontrol" | "guncelleme" | "acik";

/** Bayt → "54 MB" (mobil kota görünür olsun). */
function mb(bayt: number): string {
  return `${Math.round(bayt / 1_000_000)} MB`;
}

export function MobileUpdateGate({ children }: { children: React.ReactNode }) {
  const s = useDesignStyles(createStyles);
  const d = useDesign();
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  // Android DIŞI (web + iOS): kapı hiç kurulmaz. Web'i masaüstü client güncelliyor, iOS'ta
  // doğrudan APK kurulumu yok → beklemenin karşılığı sıfır olurdu.
  const [durum, setDurum] = useState<Durum>(() =>
    Platform.OS === "android" ? "kontrol" : "acik",
  );
  const [atlaGorunur, setAtlaGorunur] = useState(false);
  const [surum, setSurum] = useState<MobilSurum | null>(null);
  const bittiRef = useRef(false);

  const { oran, eta, hata, bilgi, kurulumAcildi, paketHazir, guncelle } = useApkGuncelleme(surum);

  /** Kapıyı aç ve BİR DAHA kapanmayacağını işaretle (geç gelen sonuç ekranı geri almasın). */
  const kapiyiAc = useCallback(() => {
    bittiRef.current = true;
    setDurum("acik");
  }, []);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const zamanAsimi = setTimeout(() => {
      if (!bittiRef.current) kapiyiAc();
    }, KONTROL_ZAMAN_ASIMI_MS);
    const atlaTimer = setTimeout(() => setAtlaGorunur(true), ATLA_GORUNME_MS);

    void (async () => {
      const r = await guncellemeVarMi();
      if (bittiRef.current) return; // zaman aşımı/Atla ile ZATEN açıldı → ekranı geri ALMA
      bittiRef.current = true;
      clearTimeout(zamanAsimi);
      if (r.varMi && r.surum) {
        setSurum(r.surum);
        setDurum("guncelleme");
      } else {
        setDurum("acik");
      }
    })();

    return () => {
      bittiRef.current = true;
      clearTimeout(zamanAsimi);
      clearTimeout(atlaTimer);
    };
  }, [kapiyiAc]);

  const simdilikDevam = useCallback(() => {
    // ⚠️ Bant-susturma yalnız HİÇBİR ŞEY BAŞLAMADIYSA işaretlenir. İndirme sürüyor ya da paket
    // tam inmişse ([5.7c]: oran===null "hiç başlamadı"yı "tamamlandı"dan ayıramazdı) bandı
    // susturmak, paketi kurmanın tek yolunu da kapatırdı; bant durur ki tek dokunuşla sürsün.
    // [5.7a] O iki durumda ise KURULUM-ERTELEMESİ konur: uçuşta kalan guncelle() indirme
    // bitince yükleyiciyi kullanıcının o anki işinin üstüne SORMADAN açamaz.
    if (surum) {
      if (oran === null && !paketHazir) guncellemeyiAtla(surum.versionCode);
      else kurulumunuErtele(surum.versionCode);
    }
    kapiyiAc();
  }, [surum, oran, paketHazir, kapiyiAc]);

  if (durum === "acik") return <>{children}</>;

  const indiriliyor = oran !== null;

  const ekran = (
    // [S5 adım 8 / kapsam-1] Kök artık kaydırılabilir ve güvenli alanı okuyor. Yatay telefonda
    // (yükseklik 360-430) logo + marka + kart yüksekliği aşıyor, "Şimdilik devam et" ekranın
    // ALTINDA kalıyordu: açılış kapısı ASLA kalıcı kilitlenmemeli ilkesi görsel olarak kırılıyordu.
    <ScrollView
      style={s.fill}
      contentContainerStyle={[
        s.root,
        {
          paddingTop: Math.max(d.space.xl, insets.top),
          paddingBottom: Math.max(d.space.xl, insets.bottom),
          paddingLeft: Math.max(d.space.xl, insets.left),
          paddingRight: Math.max(d.space.xl, insets.right),
        },
      ]}
      testID="mobil-acilis-kapisi"
      keyboardShouldPersistTaps="handled"
    >
      <Image source={LOGO} style={s.logo} resizeMode="contain" />
      <Text style={s.brand}>PEMF Vet</Text>

      {durum === "kontrol" ? (
        <>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={s.note}>{t("guncelleme.kontrolEdiliyor")}</Text>
          {atlaGorunur ? (
            <Button variant="ghost" label={t("guncelleme.atla")} accessibilityLabel={t("guncelleme.atlaEtiketi")} onPress={kapiyiAc} testID="kapi-atla" />
          ) : null}
        </>
      ) : (
        <Panel title={t("guncelleme.hazir", { version: surum?.version })} icon={<Download />} style={s.panel}>
          <Text style={[s.body, hata ? s.warn : null]}>
            {hata ||
              bilgi ||
              (indiriliyor
                ? // ⚠️ Yalnız yüzde YETMEZ: 128 MB'lık bir pakette kullanıcı ne kadar veri
                  // harcadığını da görmeli (mobil kota). MB'ler manifest boyutundan türetilir.
                  // Kalan süre anlık hızdan (launcher paritesi, 2026-08-27) — ölçülemediyse gizli.
                  t("guncelleme.indiriliyorKapi", { yuzde: Math.round((oran ?? 0) * 100), mb: mb((oran ?? 0) * (surum?.size ?? 0)), toplam: mb(surum?.size ?? 0), eta: eta ? ` · ${eta}` : "" })
                : surumNotu(surum, i18n.language) || t("guncelleme.kapiOneri"))}
          </Text>

          {oran !== null ? (
            <View style={s.track}>
              <View style={[s.bar, { width: `${Math.round(oran * 100)}%` }]} />
            </View>
          ) : (
            // Kurulum bir kez açıldıysa düğme "tekrar dene" işlevindedir; aynı metni bırakmak kullanıcıya hiçbir şey olmamış gibi
            // görünürdü. İkinci dokunuş İNDİRMEZ: dosya diskte tamdır, doğrudan yükleyici açılır.
            <Button
              block
              label={kurulumAcildi ? t("guncelleme.kurulumuTekrarAc") : t("guncelleme.guncelleVeKur")}
              accessibilityLabel={t("guncelleme.indirKurEtiketi", { version: surum?.version })}
              onPress={guncelle}
              testID="kapi-guncelle"
            />
          )}

          {/* ⚠️ İNDİRME SÜRERKEN DE DURUR — 128 MB'lık paket mobil şebekede dakikalar sürebilir;
              kullanıcıyı o süre boyunca uygulamanın dışında tutmak kabul edilemez. Ayrılırsa
              indirme diskte kalır, bant kaldığı yerden sürdürür. */}
          <Button variant="secondary" size="lg" block label={t("guncelleme.simdilikDevam")} accessibilityLabel={t("guncelleme.ertele")} onPress={simdilikDevam} testID="kapi-devam" />
        </Panel>
      )}
    </ScrollView>
  );

  // ⚠️ 22-SON A2.2 (L1-7.11'in ikiz yeri): kapı `PemfApp`'in `LiveDataProvider`'ının DIŞINDA ve AuthGate'ten ÖNCE çizilir —
  // bobinler çalışırken soğuk açılışta "kontrol" (≤ 7 sn) ve "güncelleme" (süresiz) ekranlarında da ACİL DURDUR olmalı. Kapı kapalıyken
  // kendi canlı veri sağlayıcısı kurulur (kapı açılınca söker; aynı anda iki sağlayıcı YOK) ve AYNI `GlobalEmergencyStop` çizilir
  // (görünürlük yalnız donanım durumu; Ö.4-Y8).
  return (
    <LiveDataProvider>
      <View style={s.fill}>
        {ekran}
        <GlobalEmergencyStop />
      </View>
    </LiveDataProvider>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    fill: { flex: 1, backgroundColor: colors.background },
    // İçerik sığdığında ORTALANIR (flexGrow + justifyContent), sığmadığında kaydırılır. Kenar boşluğu çizimde verilir (güvenli alan).
    root: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: d.space.lg },
    logo: { width: d.control.main * 1.6, height: d.control.main * 1.6 },
    brand: { color: colors.text, fontSize: d.type.screen, fontWeight: "700" },
    note: { color: colors.textSecondary, fontSize: d.type.body, textAlign: "center" },
    panel: { width: "100%", maxWidth: d.layout.dialog },
    body: { color: colors.textSecondary, fontSize: d.type.body, lineHeight: Math.round(d.type.body * 1.45) },
    warn: { color: colors.warn },
    track: { height: d.space.sm, borderRadius: radius.pill, backgroundColor: colors.surfaceSelected, overflow: "hidden" },
    bar: { height: "100%", borderRadius: radius.pill, backgroundColor: colors.accent },
  });
