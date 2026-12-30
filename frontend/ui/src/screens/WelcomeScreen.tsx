// Author: mertaygn, cglrgrkn
/**
 * Karşılama — profil her açılışta sorulur (tasarım s. 126–127, 158). Üç profil eşit boyda kart; bilgisayarda yan yana, dar ekranda alt alta.
 * Geç gelen bilgi (süren seans, "İnternet yok") kartların ALTINDA yazar: belirince kartlar kaymaz, o anda basan yanlış profile basmaz (INC-A-67).
 */
import { type ReactNode, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowRight, Heart, LogOut, Microscope, Stethoscope, UserRound, WifiOff } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import { LangPicker } from "@/components/domain/LangPicker";
import { RunningSessionStrip } from "@/components/domain/RunningSessionStrip";
import { Button } from "@/components/ui/Button";
import { EstopLatchBand } from "@/components/ui/EstopLatchBand";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";
import { IconButton } from "@/components/ui/IconButton";
import { InfoLine } from "@/components/ui/InfoLine";
import { STOP_BAR_GAP } from "@/components/ui/stopBarPlacement";
import { tintIcon } from "@/components/ui/tintIcon";
import { useAuth } from "@/context/AuthContext";
import { useEntitlement } from "@/context/EntitlementContext";
import { useLiveData } from "@/context/LiveDataContext";
import { type UserMode, useUserMode } from "@/context/UserModeContext";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { useTeardownGuard } from "@/hooks/useTeardownGuard";
import { DemoButton } from "@/tutorial/DemoButton";
import { installedModes } from "@/services/installedProfiles";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

const LOGO = require("../../assets/icon.png");

/** Üç kartın yan yana sığdığı en dar pencere; altında kartlar alt alta. */
const CARDS_IN_ROW_MIN = 900;
/** Pencerenin kartlar dışında kalan payı: üst çubuk, başlık, alt şerit, ACİL DURDUR. */
const AROUND_CARDS = 560;
const CARD_HEIGHT = { min: 220, max: 400 };
/** Simge + ad + dört satır açıklama + "Aç": kartın bundan artan boyu simgenin altına gider. */
const CARD_CONTENT = 345;

interface Profile { mode: Exclude<UserMode, null>; icon: ReactNode; name: string; text: string; shortText: string; label: string; hint: string }

export function WelcomeScreen() {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const d = useDesign();
  const { setUserMode } = useUserMode();
  const { session, logout } = useAuth();
  const { dogrulanamadi, dogrulamaNedeni } = useEntitlement();
  // INC-D-14 (UX-070): "İnternet yok" YALNIZ ağ hatasında — yetki reddi / çevrimdışı devralınan oturumda internet VAR olabilir.
  const offline = dogrulanamadi && dogrulamaNedeni === "ag";
  const { width, height } = useResponsive();
  const insets = useSafeAreaInsets();
  const guardTeardown = useTeardownGuard();
  // Yüzen ACİL DURDUR çubuğu görünürken son satır altında kalmasın.
  const [stopHeight, setStopHeight] = useState(0);
  const inRow = !d.phone && width >= CARDS_IN_ROW_MIN;
  // 2.4.5 #8: kartlar alt altayken sayfanın sonu ekranın altında kalır → süren seansın satırı ACİL DURDUR'un hemen üstünde durur.
  const { snapshot, gercekSnapshot } = useLiveData();
  const docked = !inRow && (gercekSnapshot ?? snapshot).activeTreatment?.isActive === true;
  const [dockHeight, setDockHeight] = useState(0);
  const cardHeight = Math.min(CARD_HEIGHT.max, Math.max(CARD_HEIGHT.min, height - AROUND_CARDS));

  const profiles: Profile[] = [
    { mode: "pet_owner", icon: <Heart />, name: t("ayarlar.profil.modSahip"), text: t("giris.hosGeldin.sahipAciklama"), shortText: t("giris.hosGeldin.sahipKisa"), label: t("giris.hosGeldin.sahipProfilEtiketi"), hint: t("giris.hosGeldin.sahipIpucu") },
    { mode: "veterinarian", icon: <Stethoscope />, name: t("ayarlar.profil.modVeteriner"), text: t("giris.hosGeldin.veterinerAciklama"), shortText: t("giris.hosGeldin.veterinerKisa"), label: t("giris.hosGeldin.veterinerProfilEtiketi"), hint: t("giris.hosGeldin.veterinerIpucu") },
    { mode: "researcher", icon: <Microscope />, name: t("ayarlar.profil.modArastirma"), text: t("giris.hosGeldin.arastirmaAciklama"), shortText: t("giris.hosGeldin.arastirmaKisa"), label: t("giris.hosGeldin.arastirmaProfilEtiketi"), hint: t("giris.hosGeldin.arastirmaIpucu") },
  ];
  // Masaüstü istemcinin kurduğu profiller (?profiles). null → hepsi (mobil / bilgi yok).
  const installed = installedModes();
  const shown = profiles.filter((p) => !installed || installed.has(p.mode));

  // HASTA GÜVENLİĞİ: bu ekrana seans sürerken de gelinebilir. Çıkış, geriye kalan tek yolu (yeniden profil seçip Seans'a dönmek) da kapatır →
  // önce onay + durdurma.
  const signOut = async () => { if (await guardTeardown(t("kabuk.cikis.eylemAdi"))) logout(); };

  return (
    <View style={s.root}>
      <ScrollView
        contentContainerStyle={[s.content, {
          paddingTop: insets.top + s.edge.paddingVertical,
          paddingBottom: insets.bottom + s.edge.paddingVertical + stopHeight + (docked ? dockHeight + STOP_BAR_GAP : 0),
          paddingLeft: Math.max(s.edge.paddingHorizontal, insets.left),
          paddingRight: Math.max(s.edge.paddingHorizontal, insets.right),
        }]}
        bounces={false}
      >
        <View style={s.topBar}>
          <Image source={LOGO} style={s.logo} resizeMode="contain" />
          <Text style={s.brand}>PEMF Vet</Text>
          {/* Y184: dil seçici Çıkış'ın yanında (Ayarlar'la AYNI kayıt; bayrak kapalıyken çizilmez). */}
          <LangPicker short={d.phone} />
          {inRow && session?.email ? (
            <View style={s.account}>
              <UserRound color={colors.textSecondary} size={s.smallIcon.width} />
              <Text style={s.email} numberOfLines={1}>{session.email}</Text>
            </View>
          ) : null}
          {inRow
            ? <Button variant="secondary" icon={<LogOut />} label={t("kabuk.cikis.baslik")} accessibilityLabel={t("kabuk.cikis.etiket")} onPress={signOut} />
            : <IconButton label={t("kabuk.cikis.etiket")} onPress={signOut}><LogOut color={colors.textSecondary} size={s.smallIcon.width} /></IconButton>}
        </View>

        <View style={[s.column, inRow && height >= CARD_HEIGHT.max + AROUND_CARDS && s.columnRoomy]}>
          {/* D1.81 · Y4: uygulama acil durdurmadan sonra yeniden açılırsa ilk ekranda da mandal durumu ve "Kilidi aç" görünür. */}
          <EstopLatchBand />
          <View style={s.heading}>
            <Text style={s.title} accessibilityRole="header">{t("giris.hosGeldin.altBaslik")}</Text>
            {/* UX-070 (Y562): ürün NE — ilk açılışta tek satır tanım. */}
            <Text style={s.product} testID="karsilama-urun">{t("giris.hosGeldin.urun")}</Text>
          </View>
          <View style={inRow ? s.cardsInRow : s.cardsStacked}>
            {shown.map((p) => (
              <Pressable
                key={p.mode}
                style={inRow ? [s.card, { minHeight: cardHeight }] : [s.card, s.cardStacked]}
                onPress={() => setUserMode(p.mode)}
                accessibilityRole="button"
                accessibilityLabel={p.label}
                accessibilityHint={p.hint}
              >
                <View style={inRow ? [s.iconAbove, { marginBottom: s.iconAbove.marginBottom + Math.max(0, cardHeight - CARD_CONTENT) }] : null}>{tintIcon(p.icon, colors.accent, (inRow ? s.iconAbove : s.iconBeside).width)}</View>
                <View style={inRow ? s.cardText : s.cardTextStacked}>
                  <Text style={inRow ? s.cardTitle : s.cardTitleStacked}>{p.name}</Text>
                  <Text style={inRow ? s.cardBody : s.cardBodyStacked}>{inRow ? p.text : p.shortText}</Text>
                  {inRow ? (
                    <View style={s.open}>
                      <Text style={s.openText}>{t("giris.hosGeldin.ac")}</Text>
                      <ArrowRight color={colors.accent} size={s.smallIcon.width} />
                    </View>
                  ) : null}
                </View>
              </Pressable>
            ))}
          </View>
          {/* BG16: seans sürerken sayfa yenilenirse profil yeniden sorulur (hatırlanmaz) — süren seans burada yazar. Seans yoksa [Gösterim kipi]
              (INC-A-64 (3)): programı birine göstermek için, profil seçtirmeden, örnek verilerle. */}
          {docked ? null : <RunningSessionStrip><DemoButton /></RunningSessionStrip>}
          {offline ? <InfoLine icon={<WifiOff />} text={t("giris.hosGeldin.internetYok")} testID="karsilama-internet-yok" /> : null}
        </View>
      </ScrollView>
      {docked ? (
        <View
          style={[s.dock, {
            bottom: insets.bottom + STOP_BAR_GAP + (stopHeight > 0 ? stopHeight + STOP_BAR_GAP : 0),
            left: Math.max(s.edge.paddingHorizontal, insets.left),
            right: Math.max(s.edge.paddingHorizontal, insets.right),
          }]}
          onLayout={(e) => setDockHeight(Math.ceil(e.nativeEvent.layout.height))}
          testID="karsilama-seans-yeri"
        >
          <RunningSessionStrip />
        </View>
      ) : null}
      {/* D1.87 · A-58 / Y23 (sahip) + 1-C §9 #1: oturum açılmamışken / internet yokken de çalışan bobin DURDURULABİLİR. Görünürlük kuralı
          kabukla AYNI (çalışan bobin / seans / STM belirsiz / teyitsiz); yeri ekranın altı, boyu bileşenin. */}
      <GlobalEmergencyStop onYukseklik={setStopHeight} />
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background },
    content: { flexGrow: 1 },
    dock: { position: "absolute" },
    edge: { paddingVertical: d.phone ? d.space.md : d.space.xl, paddingHorizontal: d.phone ? d.layout.edge : d.space.xxl + d.space.sm },
    topBar: { flexDirection: "row", alignItems: "center", gap: d.phone ? d.space.sm : d.space.lg },
    logo: { width: d.phone ? 36 : d.space.xxl + d.space.sm, height: d.phone ? 36 : d.space.xxl + d.space.sm },
    brand: { flex: 1, color: colors.text, fontSize: d.phone ? d.type.row + 1 : d.type.section, fontWeight: "700" },
    account: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: d.space.sm },
    email: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.body, fontWeight: "500" },
    smallIcon: { width: d.control.icon },
    // Üst çubuk pencereye, içerik ortadaki sütuna oturur (tasarımda 1235 px).
    column: { width: "100%", maxWidth: (d.layout.max * 3) / 4, alignSelf: "center", gap: d.layout.gap, paddingTop: d.phone ? d.space.lg : d.space.xl },
    columnRoomy: { paddingTop: d.space.xxl * 2 + d.space.sm },
    heading: { gap: d.space.sm, marginBottom: d.phone ? 0 : d.space.sm },
    title: { color: colors.text, fontSize: d.phone ? d.type.screen + 6 : d.type.figure, fontWeight: "700", letterSpacing: -0.6 },
    product: { color: colors.textSecondary, fontSize: d.phone ? d.type.body : d.type.section - 1 },
    cardsInRow: { flexDirection: "row", alignItems: "stretch", gap: d.layout.gap },
    cardsStacked: { gap: d.layout.gap },
    card: { flex: 1, minWidth: 0, padding: d.space.xl + d.space.sm - 2, borderWidth: 1, borderColor: colors.line, borderRadius: radius.panel, backgroundColor: colors.surface },
    // Alt alta dizilimde `flex: 1` YÜKSEKLİKTİR: kart içeriğinden kısalıp uzun yazıda sonrakinin altında kalıyordu (320 px).
    cardStacked: { flexGrow: 0, flexShrink: 0, flexBasis: "auto", flexDirection: "row", alignItems: "center", gap: d.space.md + 2, padding: d.space.lg, minHeight: d.space.xxl * 4 },
    iconAbove: { width: d.space.xxl * 2, marginBottom: d.space.xl },
    iconBeside: { width: d.space.xxl + d.space.xs + 2 },
    // Adlar aynı hizada başlar (açıklama kaç satır olursa olsun), "Aç" kartın dibindedir.
    cardText: { flexGrow: 1, gap: d.space.md + 2 },
    cardTextStacked: { flex: 1, minWidth: 0, gap: d.space.xs },
    cardTitle: { color: colors.text, fontSize: d.type.screen + 2, fontWeight: "700", letterSpacing: -0.3 },
    cardTitleStacked: { color: colors.text, fontSize: d.type.section, fontWeight: "700" },
    cardBody: { color: colors.textSecondary, fontSize: d.type.row, lineHeight: Math.round(d.type.row * 1.5) },
    cardBodyStacked: { color: colors.textSecondary, fontSize: d.type.body },
    open: { flexDirection: "row", alignItems: "center", gap: d.space.sm, marginTop: "auto", paddingTop: d.space.xs + 2 },
    openText: { color: colors.accent, fontSize: d.type.row, fontWeight: "600" },
  });
