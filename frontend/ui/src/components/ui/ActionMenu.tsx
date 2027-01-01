// Author: mertaygn, cglrgrkn
/**
 * ActionMenu — bir düğmenin menüsü (tasarım s. 36, 37): bilgisayarda düğmenin altında açılır ve sayfayı itmez, telefonda alttan yapraktır (s. 143).
 *
 *   const button = useRef<View>(null);
 *   <View ref={button} collapsable={false}><IconButton … onPress={() => setOpen(true)} /></View>
 *   <ActionMenu visible={open} onClose={() => setOpen(false)} anchor={button} title="Pamuk · 16:40"
 *     items={[{ key: "note", label: t("…"), icon: <Pencil />, onPress: … }, { key: "del", label: t("ortak.sil"), icon: <Trash2 />, danger: true, onPress: … }]} />
 *
 * Menü seans sürerken de açılır (not yazmak, rapor almak beklemez). Telefon uygulamasında bu pencere kabuğun ACİL DURDUR'unu örterdi → kendi
 * çubuğunu çizer (`ModalEmergencyStop`, Y221).
 */
import { Fragment, ReactNode, RefObject, useEffect, useState } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Check, Lock } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CloseButton } from "@/components/ui/CloseButton";
import { ModalEmergencyStop } from "@/components/ui/ModalEmergencyStop";
import { ModalToast } from "@/components/ui/ModalToast";
import { onBack, TapGuardLayer, useClosingWindow } from "@/components/ui/TapGuardLayer";
import { useWindowTurn } from "@/hooks/useWindowTurn";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import type { LockedItem } from "@/hooks/useLock";
import { useResponsive } from "@/hooks/useResponsive";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export interface MenuAction {
  key: string;
  label: string;
  /** Adın altında: işin ne yaptığı ya da neden kapalı olduğu. */
  detail?: string;
  icon?: ReactNode;
  onPress: () => void;
  /** Geri alınamayan iş: yazısı kırmızı. */
  danger?: boolean;
  disabled?: boolean;
  /** Bu hesapta kapalı: gri + kilit; basınca menü kapanır, nedeni söylenir. */
  locked?: LockedItem | null;
  /** Verilirse satır seçenektir: seçili olanın sağında onay imi durur. */
  selected?: boolean;
  /** Bu satırdan önce bölme çizgisi. */
  divided?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

export interface ActionMenuProps {
  visible: boolean;
  onClose: () => void;
  /** Menüyü açan düğmenin kabı. */
  anchor: RefObject<View | null>;
  /** Telefondaki yaprağın başlığı; bilgisayarda yalnız sesli okunur. */
  title: string;
  items: MenuAction[];
  /** Bilgisayarda menü düğmenin sol kenarından başlar; verilmezse sağ kenarına dayanır (satır sonundaki «⋮»). */
  fromLeft?: boolean;
  testID?: string;
}

interface Box { x: number; y: number; width: number; height: number }

export function ActionMenu({ visible, onClose, anchor, title, items, fromLeft, testID }: ActionMenuProps) {
  const insets = useSafeAreaInsets();
  const { width, height } = useResponsive();
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  const [box, setBox] = useState<Box | null>(null);
  const [stopSpace, setStopSpace] = useState(0);
  const closing = useClosingWindow(visible);
  const turn = useWindowTurn(visible, closing);
  const sheet = d.phone;

  useEffect(() => {
    if (!visible || sheet) return undefined;
    anchor.current?.measureInWindow((x, y, w, h) => setBox({ x, y, width: w, height: h }));
    return () => setBox(null);
  }, [visible, sheet, anchor, width, height]);

  const list = (
    <ScrollView style={s.body} contentContainerStyle={s.bodyContent} showsVerticalScrollIndicator={false}>
      {items.map((item) => {
        const { locked } = item;
        const color = item.disabled || locked ? colors.textTertiary : item.danger ? colors.dangerText : colors.text;
        const symbol = locked ? <Lock /> : item.icon;
        const name = item.accessibilityLabel ?? item.label;
        const spoken = locked ? locked.named(name) : name;
        return (
          <Fragment key={item.key}>
            {item.divided ? <View style={s.divider} /> : null}
            <Pressable
              style={s.item}
              onPress={() => { onClose(); (locked ? locked.explain : item.onPress)(); }}
              disabled={item.disabled}
              accessibilityRole={item.selected === undefined ? "menuitem" : "radio"}
              accessibilityLabel={item.detail ? `${spoken}. ${item.detail}` : spoken}
              accessibilityHint={locked?.text}
              accessibilityState={item.selected === undefined ? { disabled: !!item.disabled } : { checked: item.selected }}
              testID={item.testID}
            >
              {symbol ? tintIcon(symbol, locked ? colors.textTertiary : item.danger ? colors.dangerText : colors.textSecondary, s.icon.width) : null}
              {item.detail ? (
                <View style={s.texts}>
                  <Text style={[s.name, { color }]}>{item.label}</Text>
                  <Text style={[s.detail, { color: item.disabled || locked ? colors.textTertiary : colors.textSecondary }]}>{item.detail}</Text>
                </View>
              ) : <Text style={[s.label, { color }]}>{item.label}</Text>}
              {item.selected ? <Check color={colors.accent} size={s.icon.width} /> : null}
            </Pressable>
          </Fragment>
        );
      })}
    </ScrollView>
  );

  return (
    <Modal visible={turn.visible} onDismiss={turn.onDismiss} transparent animationType={sheet ? "slide" : "none"} onRequestClose={closing ? undefined : onBack(onClose)}>
      <TapGuardLayer closing={closing}>
        {/* dokunma-hedefi: muaf (perde — hedef değil, dışına dokununca kapanır) */}
        <Pressable style={[s.backdrop, sheet && s.backdropSheet]} onPress={onClose} testID={testID ? `${testID}-perde` : undefined}>
          {/* dokunma-hedefi: muaf (kart — satır aralığına dokunmak menüyü kapatmaz) */}
          <Pressable
            onPress={() => {}}
            accessibilityRole="menu"
            accessibilityLabel={title}
            testID={testID}
            style={[
              s.card,
              sheet
                ? [s.sheet, { maxHeight: Math.round(height * 0.85), paddingBottom: insets.bottom + stopSpace }]
                : menuPlace(box, items.reduce((rows, { detail }) => rows + (detail ? 1.5 : 1), 0), { width, height, top: insets.top, bottom: insets.bottom + stopSpace }, d, fromLeft),
            ]}
          >
            {sheet ? (
              <View style={s.header}>
                <Text style={s.title} accessibilityRole="header">{title}</Text>
                <CloseButton onPress={onClose} />
              </View>
            ) : null}
            {list}
          </Pressable>
        </Pressable>
      </TapGuardLayer>
      <ModalToast />
      <ModalEmergencyStop onHeight={setStopSpace} />
    </Modal>
  );
}

/** Menü düğmenin sağ (`fromLeft`: sol) kenarına dayanır; altta yer yoksa düğmenin üstünde açılır. Düğmenin yeri ölçülene dek (bir kare) tarayıcıda görünmez. */
export function menuPlace(box: Box | null, rows: number, screen: { width: number; height: number; top: number; bottom: number }, d: Design, fromLeft = false) {
  const gap = d.space.xs;
  const edge = d.space.sm;
  if (!box) return { right: edge, top: screen.top + edge, opacity: Platform.OS === "web" ? 0 : 1 };
  const below = screen.height - screen.bottom - edge - (box.y + box.height + gap);
  // Düğme ACİL DURDUR çubuğunun yanındaysa üste açılan menü çubuğun üstünde biter.
  const bottom = Math.max(screen.height - box.y + gap, screen.bottom + edge);
  const above = screen.height - bottom - screen.top - edge;
  const wanted = rows * d.control.min + 2 * d.space.sm;
  const right = Math.max(edge, screen.width - box.x - box.width);
  const side = fromLeft ? { left: box.x, maxWidth: screen.width - box.x - edge } : { right, maxWidth: screen.width - right - edge };
  return below < wanted && above > below
    ? { ...side, bottom, maxHeight: above }
    : { ...side, top: box.y + box.height + gap, maxHeight: below };
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    backdrop: { flex: 1 },
    backdropSheet: { justifyContent: "flex-end", backgroundColor: colors.scrim },
    card: {
      position: "absolute",
      minWidth: d.control.slot * 5,
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.panel,
      borderWidth: 1,
      borderColor: colors.controlLine,
      overflow: "hidden",
    },
    sheet: { position: "relative", backgroundColor: colors.surface, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
    header: { flexDirection: "row", alignItems: "center", gap: d.space.md, paddingTop: d.space.md, paddingLeft: d.space.lg, paddingRight: d.space.sm },
    title: { flex: 1, color: colors.text, fontSize: d.type.section, fontWeight: "700" },
    body: { flexShrink: 1, flexGrow: 0 },
    bodyContent: { paddingVertical: d.space.sm },
    item: { flexDirection: "row", alignItems: "center", gap: d.space.md, minHeight: d.control.min, paddingVertical: d.space.sm, paddingHorizontal: d.space.lg },
    icon: { width: d.control.icon },
    label: { flexGrow: 1, flexShrink: 1, fontSize: d.type.body },
    texts: { flexGrow: 1, flexShrink: 1, gap: 2 },
    name: { fontSize: d.type.body, fontWeight: "600" },
    detail: { fontSize: d.type.small },
    divider: { height: 1, backgroundColor: colors.line, marginVertical: d.space.xs },
  });
