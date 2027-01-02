// Author: mertaygn, cglrgrkn
/**
 * ScrollableModalCard — kısa ekranda KAYDIRILABİLİR, eylem satırı SABİT modal kartı.
 * [S5, 2026-09-04 responsive denetimi]
 * ====================================================================================
 * ÖLÇÜLEN DURUM: ortalanmış modallar (plan yükseltme, AI seans önerisi onayı, yedek parolası)
 * ScrollView'sız düz View'dı ve yüzde tabanlı `maxHeight` kullanıyordu. Yatay telefonda
 * (360-430 px yükseklik) ve klavye açıkken kartın ALTI (Onayla / Anladım / Kaydet düğmeleri)
 * ekran dışında kalıyor ve KAYDIRILAMIYORDU → hekim onay veremiyordu.
 *
 * TASARIM:
 *  · maxHeight YÜZDE DEĞİL mutlak: pencere − güvenli alanlar − kenar boşluğu (çentikli/yatay
 *    cihazda yüzde hesabı yanıltıyordu).
 *  · Gövde `ScrollView` (flexShrink:1) — Yoga'da çocuklar varsayılan `flexShrink:0` olduğu için
 *    maxHeight aşılınca taşıyorlardı; ekranB-10'un kök nedeni buydu.
 *  · `footer` ScrollView'in DIŞINDA → eylem satırı HER ZAMAN görünür (onay/iptal kaybolmaz).
 *  · KLAVYE (2.4.5 GE-K1): RN Modal penceresi klavyeyle DARALMAZ (kenardan kenara çizim) → yeri `KeyboardRoom` açar,
 *    kartın tavanı kalan yerdir, yazılan kutu görünür alana kayar (`useFocusedFieldScroll`), eylem satırı
 *    klavyenin üstünde durur. Yer çok azsa başlık yazarken çizilmez ve boşluklar kısalır; yan çevrik telefonda eylemler gövdenin YANINDA,
 *    ACİL DURDUR kartın sağındadır (ikisi de alçak şeride alt alta sığmaz).
 *
 * ⚠️ Perde ve kart `Pressable`'dır ama DOKUNMA HEDEFİ DEĞİLDİR (dokunuş yutucu) —
 * dokunma-hedefi kapısı için muaf yorumları aşağıdadır.
 *
 * SÜRÜKLEYEREK SEÇİM PENCEREYİ KAPATMAZ (sahip 13 Kasım 2026: AI önerisinde doz kutusundaki değeri fare sol tuşu basılı sürükleyerek
 * seçerken pencere kendi kendine kapanıyordu). Neden: web'de (react-native-web) `onPress` tarayıcının `click` olayıdır; basış kartın
 * İÇİNDE (metin kutusu) başlayıp perdede bırakılınca `click` ikisinin ortak atasına — PERDEYE — gider → "perdeye dokunuldu" sanılırdı.
 * Artık kartta başlayan basış işaretlenir (`onPressIn`); perdeye düşen İLK `click` kapatmaz. Perdede başlayıp perdede biten dokunuş
 * eskisi gibi kapatır.
 *
 * GÖRÜNÜŞ (TG2a, tasarım s. 5 / 18): panel rengi kart, belirgin kenar, başlık + simge, dipte çizgiyle ayrılan eylem satırı. Yeni pencere
 * `title` + `icon` + `onClose` verir, kendi başlığını çizmez; `align="auto"` telefonda alttan açılan YAPRAK, bilgisayarda ortada penceredir.
 */
import { Children, ReactNode, useEffect, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CloseButton } from "@/components/ui/CloseButton";
import { KeyboardRoom } from "@/components/ui/KeyboardRoom";
import { ModalEmergencyStop } from "@/components/ui/ModalEmergencyStop";
import { ModalToast } from "@/components/ui/ModalToast";
import { tintIcon } from "@/components/ui/tintIcon";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { STOP_BAR_COMPACT_WIDTH, STOP_BAR_GAP } from "@/components/ui/stopBarPlacement";
import { useFocusedFieldScroll } from "@/hooks/useFocusedFieldScroll";
import { useKeyboardLift } from "@/hooks/useKeyboardLift";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { useToastAvoids } from "@/components/ui/ownStops";
import { onBack, TapGuardLayer, useClosingWindow } from "@/components/ui/TapGuardLayer";
import { useWindowTurn } from "@/hooks/useWindowTurn";

export interface ScrollableModalCardProps {
  visible: boolean;
  /** Android geri tuşu / Escape. */
  onRequestClose: () => void;
  /** Perdeye dokununca (verilmezse perde dokunuşu yutulur, kapatmaz). */
  onBackdropPress?: () => void;
  /** Standart başlık: simge + ad + (verilirse) X. */
  title?: string;
  icon?: ReactNode;
  /** `danger`: silme penceresi, simge kırmızı. */
  tone?: "accent" | "danger";
  onClose?: () => void;
  /** Başlıkta, X'in solunda duran düğmeler (`title` ile). */
  actions?: ReactNode;
  /** Verilmezse `<testID>-close`. */
  closeTestID?: string;
  /** Kendi başlığını çizen eski pencereler için; yeni pencere `title` verir. */
  header?: ReactNode;
  /** Kaydırma alanının ALTINDA sabit kalan eylem satırı (Onayla / Vazgeç). */
  footer?: ReactNode;
  /** Uzun içerikte kaydırma çubuğu görünür: son düğme pencerenin kenarında kesildiğinde altta devamı olduğu anlaşılsın. */
  scrollBar?: boolean;
  children: ReactNode;
  maxWidth?: number;
  /** "center" (varsayılan) · "bottom" (yaprak) · "auto" (telefonda yaprak, ötekilerde ortada). */
  align?: "center" | "bottom" | "auto";
  cardStyle?: object;
  contentStyle?: object;
  testID?: string;
  accessibilityLabel?: string;
  /** Üstüne başka pencere açılıp hemen gizlenen pencere için `false`: kapanış geçişi alttakini örtmesin. */
  animate?: boolean;
}

export function ScrollableModalCard({
  visible,
  onRequestClose,
  onBackdropPress,
  title,
  icon,
  tone = "accent",
  onClose,
  actions,
  closeTestID,
  header,
  footer,
  scrollBar = false,
  children,
  maxWidth,
  align = "center",
  cardStyle,
  contentStyle,
  testID,
  accessibilityLabel,
  animate = true,
}: ScrollableModalCardProps) {
  const insets = useSafeAreaInsets();
  const { height, isShort } = useResponsive();
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  // Seans sürerken ACİL DURDUR kartın altında görünür: kart kısalır ve yukarı kayar, eylem satırı çubuğun altında KALMAZ (DA-20, G5b3c-PUI-4).
  const [altBosluk, setAltBosluk] = useState(0);
  const titleRow = useRef<View>(null);
  const ownHeader = useRef<View>(null);
  useToastAvoids(titleRow, visible);
  useToastAvoids(ownHeader, visible);
  const closing = useClosingWindow(visible);
  const turn = useWindowTurn(visible, closing);
  const sheet = align === "bottom" || (align === "auto" && d.phone);

  // Mutlak tavan: pencere − güvenli alanlar − kenar boşluğu. Yüzde hesabı çentikli/yatay
  // cihazlarda kartı ekran dışına taşırıyordu.
  const room = height - insets.top - insets.bottom;
  // Klavye açıkken kalan yer: alt sınır (`MIN_HEIGHT`) uygulanmaz, kart klavyenin altına taşardı.
  const typing = useKeyboardLift();
  const free = room - typing.lift - d.space.md;
  const beside = typing.open && isShort && free < TIGHT_HEIGHT; // yan çevrik telefon
  const tight = beside || (typing.open && free - altBosluk < TIGHT_HEIGHT);
  const stopBelow = beside ? 0 : altBosluk;
  const stopBeside = beside && altBosluk > 0 ? insets.right + STOP_BAR_COMPACT_WIDTH + 2 * STOP_BAR_GAP : undefined;
  const maxHeight = typing.open ? free - stopBelow : Math.max(MIN_HEIGHT, room - 2 * d.space.md - altBosluk);
  const { ref: bodyRef, events: bodyEvents } = useFocusedFieldScroll(turn.visible);

  // Kartın içinde başlayan basış (metin seçmek için sürükleme dahil) — perdeye düşen ilk `click` KAPATMAZ.
  const kartBasisi = useRef(false);
  useEffect(() => {
    kartBasisi.current = false;
  }, [visible]);
  const perdeBasildi = () => {
    if (kartBasisi.current) {
      kartBasisi.current = false;
      return;
    }
    onBackdropPress?.();
  };

  return (
    <Modal visible={turn.visible} onDismiss={turn.onDismiss} transparent animationType={!animate ? "none" : sheet ? "slide" : "fade"} onRequestClose={closing ? undefined : onBack(onRequestClose)}>
      <TapGuardLayer closing={closing}>
        <KeyboardRoom style={s.area} testID={testID ? `${testID}-alan` : undefined}>
          {/* dokunma-hedefi: muaf (perde — hedef değil, dokunuş yutucu) */}
          <Pressable
            style={[s.backdrop, sheet ? s.backdropSheet : s.backdropCenter, { paddingBottom: stopBelow }, stopBeside ? { paddingRight: stopBeside } : null]}
            onPress={onBackdropPress ? perdeBasildi : undefined}
            testID={testID ? `${testID}-perde` : undefined}
          >
            {/* dokunma-hedefi: muaf (kart — hedef değil, perde dokunuşunu yutar) */}
            <Pressable
              onPressIn={() => {
                kartBasisi.current = true;
              }}
              onPress={() => {
                kartBasisi.current = false;
              }}
              style={[
                s.card,
                sheet ? s.sheet : null,
                { maxWidth: maxWidth ?? d.layout.dialog, maxHeight, paddingBottom: sheet && !typing.open ? insets.bottom : 0 },
                cardStyle,
                beside ? s.cardBeside : null,
              ]}
              testID={testID}
              accessibilityLabel={accessibilityLabel}
            >
              {title && !tight ? (
                <View ref={titleRow} style={[s.header, s.titleRow]}>
                  {icon ? tintIcon(icon, tone === "danger" ? colors.dangerText : colors.accent, s.titleIcon.width) : null}
                  <Text style={s.title} accessibilityRole="header">{title}</Text>
                  {actions}
                  {onClose ? <CloseButton onPress={onClose} testID={closeTestID ?? (testID ? `${testID}-close` : undefined)} /> : null}
                </View>
              ) : null}
              {header && !tight ? <View ref={ownHeader} collapsable={false} style={s.header}>{header}</View> : null}
              <ScrollView
                ref={bodyRef}
                {...bodyEvents}
                // Gövde testID'si karttan türetilir: yapısal testler "footer gövdenin DIŞINDA" iddiasını
                // bununla ölçer (within(getByTestId(`${testID}-govde`)).queryByText(...) === null).
                testID={testID ? `${testID}-govde` : undefined}
                style={[s.body, beside && s.bodyBeside]}
                contentContainerStyle={[s.bodyContent, contentStyle, tight && s.bodyTight]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={scrollBar}
              >
                {children}
              </ScrollView>
              {footer ? <View style={[s.footer, tight && s.footerTight, beside && s.footerBeside]}>{footer}</View> : null}
            </Pressable>
          </Pressable>
        </KeyboardRoom>
      </TapGuardLayer>
      <ModalToast />
      <ModalEmergencyStop onHeight={setAltBosluk} />
    </Modal>
  );
}

/** Pencerenin alt düğmeleri: sağa yaslı tek satır, sığmayan alta iner. `footer` içine konur. Dik telefonda üç ve daha çok düğme 2 + 1
 *  kırılıyordu (göz R1-32): orada alt alta, tam genişlikte, asıl düğme (son çocuk) en üstte. */
export function ModalActions({ children }: { children: ReactNode }) {
  const s = useDesignStyles(createStyles);
  const { shellKind } = useResponsive();
  const buttons = Children.toArray(children);
  if (shellKind === "bottom" && buttons.length > 2) return <View style={s.actionsStacked}>{buttons.reverse()}</View>;
  return <View style={s.actions}>{buttons}</View>;
}

/** Çok kısa pencerede bile başlık + eylem satırı sığar. */
const MIN_HEIGHT = 240;
/** Yazarken başlık + bir kutu + eylem satırı bu yükseklikten azına sığmaz. */
const TIGHT_HEIGHT = 260;

const createStyles = (d: Design) =>
  StyleSheet.create({
    area: { flex: 1 },
    backdrop: { flex: 1, backgroundColor: colors.scrim, paddingHorizontal: d.space.md },
    backdropCenter: { alignItems: "center", justifyContent: "center" },
    backdropSheet: { justifyContent: "flex-end", paddingHorizontal: 0 },
    card: {
      width: "100%",
      alignSelf: "center",
      backgroundColor: colors.surface,
      borderRadius: radius.panel,
      borderWidth: 1,
      borderColor: colors.controlLine,
      overflow: "hidden",
    },
    sheet: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
    header: { paddingTop: d.space.lg, paddingHorizontal: d.phone ? d.space.lg : d.space.xl },
    titleRow: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    titleIcon: { width: d.control.icon + 7 },
    title: { flex: 1, color: colors.text, fontSize: d.type.section, fontWeight: "700" },
    // ⚠️ flexShrink:1 ŞART — Yoga'da çocuk varsayılanı 0'dır ve kart maxHeight'ı aşılınca gövde
    //    taşıp eylem satırını ekran dışına itiyordu (ekranB-10).
    body: { flexShrink: 1, flexGrow: 0 },
    bodyContent: { gap: d.space.sm, paddingVertical: d.space.lg, paddingHorizontal: d.phone ? d.space.lg : d.space.xl },
    footer: {
      paddingVertical: d.space.lg,
      paddingHorizontal: d.phone ? d.space.lg : d.space.xl,
      borderTopWidth: 1,
      borderTopColor: colors.line,
    },
    bodyTight: { paddingVertical: d.space.sm },
    footerTight: { paddingVertical: d.space.sm },
    // Yan çevrik telefonda yazarken: solda kutu, sağda düğmeler.
    cardBeside: { maxWidth: "100%", flexDirection: "row", alignItems: "center" },
    bodyBeside: { flex: 1, minWidth: "45%", alignSelf: "stretch" },
    footerBeside: { flexShrink: 1, borderTopWidth: 0, paddingLeft: 0 },
    actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: d.space.md },
    actionsStacked: { alignItems: "stretch", gap: d.space.sm },
  });
