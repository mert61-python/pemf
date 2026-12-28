// Author: mertaygn, cglrgrkn
import React from "react";
import { StyleSheet, Text, View, TouchableOpacity, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useResponsive } from "@/hooks/useResponsive";
import { Card } from "@/components/ui/Card";
import { AuroraBackground } from "@/components/ui/AuroraBackground";
import { FadeInView } from "@/components/ui/FadeInView";
import { colors, spacing, typography, rf, rs, layoutMax, touch } from "@/theme/tokens";
import { useUserMode } from "@/context/UserModeContext";
import { useAuth } from "@/context/AuthContext";
import { Heart, Stethoscope, FlaskConical, LogOut, Sparkles, WifiOff, Zap } from "lucide-react-native";
import { useEntitlement } from "@/context/EntitlementContext";
import { planRozetiMetni } from "@/config/entitlement";
import { installedModes } from "@/services/installedProfiles";
import { useTeardownGuard } from "@/hooks/useTeardownGuard";
import { EstopMandalBandi } from "@/components/ui/EstopMandalBandi";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";
import { DilSecici } from "@/components/domain/DilSecici";
import { RunningSessionStrip } from "@/components/domain/RunningSessionStrip";
import { GosterimDugmesi } from "@/ogretici/GosterimDugmesi";
import { useTranslation } from "react-i18next";

export function WelcomeScreen() {
  const { t } = useTranslation();
  const { setUserMode } = useUserMode();
  // `.edu` gate KALDIRILDI — araştırma modu tüm hesaplarda görünür. (Erişim, client-kurulumu +
  // aboneliğe göre belirlenecek; app tarafında e-posta şartı yok.)
  const { session, logout } = useAuth();
  const { tier, trialing, trialDaysLeft, realtime, research, dogrulanamadi, dogrulamaNedeni, hakBekleniyor } = useEntitlement();
  // INC-D-14 (UX-070): "İnternet yok" YALNIZ ağ hatasında — yetki reddi / çevrimdışı devralınan oturumda internet VAR olabilir; o zaman rozet
  // hiç çizilmez (Y562 abonelik dili geri gelmez, Y58 yer tutucu hak da gösterilmez).
  const internetYok = dogrulanamadi && dogrulamaNedeni === "ag";
  // DA-38: ilk abonelik yanıtı gelene dek de hak bilinmiyor — "Deneme · 14 gün" / "eklenti gerektirir" bir an görünüp değişmez.
  const hakBiliniyor = !dogrulanamadi && !hakBekleniyor;
  // [S2 adım 7 / ekranA-13] Kendi `width < 768` eşiği yerine ortak kabuk kararı.
  // Welcome kabuk DIŞINDA olduğu için contentWidth = pencere genişliği → anlam AYNI.
  const { width, layout, isCompact } = useResponsive();
  const insets = useSafeAreaInsets();
  const guardTeardown = useTeardownGuard();
  const isMobile = isCompact;
  const cardWrap = [styles.cardWrapper, layout === "tablet" && styles.cardWrapperTablet, isMobile && styles.cardWrapperStacked];
  // Masaüstü client'ın kurduğu profiller (?profiles). null → tüm modlar (mobil / bilgi yok).
  const installed = installedModes();
  const showMode = (m: "pet_owner" | "veterinarian" | "researcher") => !installed || installed.has(m);

  return (
    <View style={styles.root}>
      <AuroraBackground intensity={0.75} />
      {/* [S5 adım 7 / ekranA-4] Güvenli alan: çentikli telefonda üst çubuk çentiğin altında
          kalıyor, yatayda sol/sağ çentik kartları kırpıyordu. */}
      <ScrollView
        contentContainerStyle={[
          styles.container,
          {
            paddingTop: insets.top + spacing.lg,
            paddingBottom: insets.bottom + spacing.xl,
            paddingLeft: Math.max(spacing.xl, insets.left),
            paddingRight: Math.max(spacing.xl, insets.right),
          },
        ]}
        bounces={false}
      >
        {/* D1.81 · Y4 (A-58 ile tutarlı): uygulama acil durdurmadan sonra yeniden açılırsa ilk ekranda da mandal
            durumu ve "Sıfırla" görünür. */}
        <EstopMandalBandi />
        {/* BG16: seans sürerken sayfa yenilenirse profil yeniden sorulur (hatırlanmaz) — süren seans burada yazar. */}
        <RunningSessionStrip />
        <View style={styles.topBar}>
          <Text style={styles.topEmail} numberOfLines={1}>{session?.email ?? ""}</Text>
          {/* Y184: dil seçici Çıkış'ın yanında (Ayarlar'la AYNI kayıt; bayrak kapalıyken çizilmez). */}
          <DilSecici />
          {/* HASTA GÜVENLİĞİ: bu ekrana seans sürerken de gelinebilir (Ayarlar → "Farklı Bir
              Profile Geçiş Yap"). Çıkış, geriye kalan tek yolu (yeniden profil seçip Kontrol'e
              dönmek) da kapatır → önce onay + durdurma. */}
          <TouchableOpacity
            style={styles.logoutBtn}
            onPress={async () => { if (await guardTeardown(t("kabuk.cikis.eylemAdi"))) logout(); }}
            accessibilityRole="button"
            accessibilityLabel={t("kabuk.cikis.etiket")}
          >
            <LogOut size={16} color={colors.textMuted} />
            <Text style={styles.logoutText}>{t("ortak.cikis")}</Text>
          </TouchableOpacity>
        </View>
        <FadeInView style={styles.header}>
          <Text style={styles.title}>{t("giris.hosGeldin.baslik")}</Text>
          {/* UX-070 (Y562): ürün NE — ilk açılışta tek satır tanım. */}
          <Text style={styles.urun} testID="karsilama-urun">{t("giris.hosGeldin.urun")}</Text>
          <Text style={styles.subtitle}>{t("giris.hosGeldin.altBaslik")}</Text>
          <View style={styles.planRow} testID="karsilama-plan-satiri">
            {/* UX-070 (Y562): internetsizken "abonelik doğrulanamadı" korkutuyordu (ödeme yüzeyi uykuda) → "İnternet yok — çalışmaya
                devam eder". Y58 özü AYNEN: hak doğrulanamadıysa yer tutucu "Başlangıç" / deneme / gerçek-zamanlı / eklenti iddiası YOK. */}
            {hakBiliniyor || internetYok ? (
            <View style={styles.planPill} testID="karsilama-plan-rozeti">
              {internetYok ? <WifiOff size={13} color={colors.textMuted} /> : <Sparkles size={13} color={colors.primary} />}
              <Text style={[styles.planPillText, internetYok && styles.internetYokText]}>
                {internetYok ? t("giris.hosGeldin.internetYok")
                  : trialing ? planRozetiMetni({ trialing, trialDaysLeft, tier })
                    : t("giris.hosGeldin.plan", { plan: planRozetiMetni({ trialing, trialDaysLeft, tier }) })}
              </Text>
            </View>
            ) : null}
            {realtime && hakBiliniyor && (
              <View style={styles.rtPill}>
                <Zap size={12} color={colors.primary} />
                <Text style={styles.rtPillText}>{t("giris.hosGeldin.gercekZamanli")}</Text>
              </View>
            )}
          </View>
        </FadeInView>

        <View style={[styles.cardsContainer, { flexDirection: isMobile ? 'column' : 'row' }]}>
          {showMode("pet_owner") && (
          <FadeInView delay={90} style={cardWrap}>
            <TouchableOpacity
              onPress={() => setUserMode('pet_owner')}
              accessibilityRole="button"
              accessibilityLabel={t("giris.hosGeldin.sahipProfilEtiketi")}
              accessibilityHint={t("giris.hosGeldin.sahipIpucu")}
            >
              <Card variant="glass" style={styles.card}>
                <View style={[styles.iconRing, styles.ownerRing]}><Heart size={40} color={colors.primary} /></View>
                <Text style={styles.cardTitle}>{t("ayarlar.profil.modSahip")}</Text>
                <Text style={styles.cardDesc}>
                  {t("giris.hosGeldin.sahipAciklama")}
                </Text>
              </Card>
            </TouchableOpacity>
          </FadeInView>
          )}

          {showMode("veterinarian") && (
          <FadeInView delay={170} style={cardWrap}>
            <TouchableOpacity
              onPress={() => setUserMode('veterinarian')}
              accessibilityRole="button"
              accessibilityLabel={t("giris.hosGeldin.veterinerProfilEtiketi")}
              accessibilityHint={t("giris.hosGeldin.veterinerIpucu")}
            >
              <Card variant="glass" style={styles.card}>
                <View style={[styles.iconRing, styles.vetRing]}><Stethoscope size={40} color={colors.warning} /></View>
                <Text style={styles.cardTitle}>{t("ayarlar.profil.modVeteriner")}</Text>
                <Text style={styles.cardDesc}>
                  {t("giris.hosGeldin.veterinerAciklama")}
                </Text>
              </Card>
            </TouchableOpacity>
          </FadeInView>
          )}

          {showMode("researcher") && (
            <FadeInView delay={250} style={cardWrap}>
              <TouchableOpacity
                onPress={() => setUserMode('researcher')}
                accessibilityRole="button"
                accessibilityLabel={t("giris.hosGeldin.arastirmaProfilEtiketi")}
                accessibilityHint={t("giris.hosGeldin.arastirmaIpucu")}
              >
                <Card variant="glass" style={styles.card}>
                  <View style={[styles.iconRing, styles.researchRing]}><FlaskConical size={40} color={colors.violet} /></View>
                  <Text style={styles.cardTitle}>{t("ayarlar.profil.modArastirma")}</Text>
                  <Text style={styles.cardDesc}>
                    {t("giris.hosGeldin.arastirmaAciklama")}
                  </Text>
                  {/* Y58: hak doğrulanamadıysa yer tutucu hakka dayalı "eklenti gerekir" iddiası YAZILMAZ */}
                  <View style={styles.addonYeri} testID="karsilama-arastirma-notu-yeri">
                    {!research && hakBiliniyor && (
                      <View style={styles.addonNote} testID="karsilama-arastirma-notu">
                        <Text style={styles.addonNoteText}>{t("giris.hosGeldin.arastirmaEklentisi")}</Text>
                      </View>
                    )}
                  </View>
                </Card>
              </TouchableOpacity>
            </FadeInView>
          )}
        </View>
        {/* INC-A-64 (3): programı birine göstermek için — profil seçtirmeden, örnek verilerle. */}
        <GosterimDugmesi />
      </ScrollView>
      {/* D1.87 · A-58 / Y23 (sahip) + 1-C §9 #1: oturum açılmamışken / internet yokken de çalışan bobin DURDURULABİLİR.
          Eskiden burada yalnız mandal bandı ("Sıfırla") vardı — ekran durduramadan mandalı kaldırabiliyordu. Görünürlük
          kuralı kabukla AYNI (çalışan bobin / seans / STM belirsiz / teyitsiz). */}
      <GlobalEmergencyStop />
    </View>
  );
}

// INC-A-67 (2): plan rozeti ve araştırma kartının "eklenti gerektirir" notu abonelik yanıtıyla (geç gelen veri) görünür / kaybolur → yerleri hep
// durur. Durmazsa altlarındaki profil kartları ve [Gösterim kipi] kayar, o anda basan ıskalar.
const ROZET_YAZI_SATIRI = rf(18);
const ROZET_DOLGUSU = rs(5);
const ROZET_YUKSEKLIGI = ROZET_YAZI_SATIRI + 2 * ROZET_DOLGUSU + 2;
const NOT_DOLGUSU = rs(4);
const NOT_YUKSEKLIGI = ROZET_YAZI_SATIRI + 2 * NOT_DOLGUSU + 2;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  container: {
    flexGrow: 1,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    paddingVertical: spacing.xxl,
  },
  header: {
    alignItems: 'center',
    marginBottom: spacing.xxl,
  },
  title: {
    fontSize: rf(32),
    color: colors.text,
    fontWeight: '900',
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  // UX-070: ürün tanımı — başlığın altında, sorunun üstünde.
  urun: {
    fontSize: typography.body,
    color: colors.textMuted,
    textAlign: 'center',
    marginBottom: spacing.md,
  },
  subtitle: {
    fontSize: typography.title,
    color: colors.textMuted,
    textAlign: 'center',
  },
  planRow: {
    minHeight: ROZET_YUKSEKLIGI,
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  planPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: rs(6),
    paddingVertical: ROZET_DOLGUSU,
    paddingHorizontal: spacing.md,
    borderRadius: 999,
    backgroundColor: 'rgba(79,140,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(79,140,255,0.35)',
  },
  planPillText: { color: colors.primary, fontWeight: '700', fontSize: typography.small, lineHeight: ROZET_YAZI_SATIRI },
  internetYokText: { color: colors.textMuted },
  rtPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: rs(5),
    paddingVertical: ROZET_DOLGUSU,
    paddingHorizontal: spacing.sm,
    borderRadius: 999,
    backgroundColor: 'rgba(79,140,255,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(79,140,255,0.30)',
  },
  rtPillText: { color: colors.primary, fontWeight: '700', fontSize: typography.small, lineHeight: ROZET_YAZI_SATIRI },
  addonYeri: { minHeight: NOT_YUKSEKLIGI, alignItems: 'center' },
  addonNote: {
    paddingVertical: NOT_DOLGUSU,
    paddingHorizontal: spacing.sm,
    borderRadius: 8,
    backgroundColor: 'rgba(139,92,246,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(139,92,246,0.35)',
  },
  addonNoteText: { color: colors.violet, fontWeight: '700', fontSize: typography.small, lineHeight: ROZET_YAZI_SATIRI },
  cardsContainer: {
    gap: spacing.xl,
    justifyContent: 'center',
    flexWrap: 'wrap',
    maxWidth: layoutMax.genis,
    width: '100%',
  },
  // Sarma kararı flexBasis'te; minWidth 0 ile kart kaptan taşmaz (tablet 2+1 dizilimi).
  cardWrapper: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: rs(280),
    minWidth: 0,
  },
  cardWrapperTablet: { flexBasis: "47%", maxWidth: rs(380) },
  // Alt alta dizilimde flexBasis YÜKSEKLİKTİR: kart 280'e kısılıp uzun metinde sonraki kartın altında kalıyordu (320 px).
  cardWrapperStacked: { flexGrow: 0, flexShrink: 0, flexBasis: "auto" },
  card: {
    alignItems: 'center',
    padding: spacing.xxl,
    gap: spacing.lg,
  },
  iconRing: {
    width: rs(84),
    height: rs(84),
    borderRadius: rs(24),
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  ownerRing: { backgroundColor: 'rgba(79,140,255,0.12)', borderColor: 'rgba(79,140,255,0.40)' },
  vetRing: { backgroundColor: 'rgba(245,158,11,0.12)', borderColor: 'rgba(245,158,11,0.40)' },
  researchRing: { backgroundColor: 'rgba(139,92,246,0.12)', borderColor: 'rgba(139,92,246,0.40)' },
  cardTitle: {
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.text,
    textAlign: 'center',
  },
  cardDesc: {
    fontSize: typography.body,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: rf(24),
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
    maxWidth: layoutMax.genis,
    width: '100%',
    marginBottom: spacing.lg,
    gap: spacing.md,
  },
  topEmail: { color: colors.textMuted, fontSize: typography.small, flex: 1 },
  // [S3 adım 7] Çıkış düğmesi 320 px'te 30 px yükseklikteydi; taban ölçekle küçülmeyen touch.min.
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: touch.min,
    gap: rs(6),
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgAlt,
  },
  logoutText: { color: colors.textMuted, fontWeight: '700', fontSize: typography.small },
});
