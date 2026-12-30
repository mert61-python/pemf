// Author: mertaygn, cglrgrkn
import { cloneElement, isValidElement, type ReactNode } from "react";
import { StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { CircleCheck, Info, TriangleAlert } from "lucide-react-native";
import { Button, type ButtonProps } from "@/components/ui/Button";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export type NoticeTone = "info" | "good" | "warn" | "danger";

const TONES: Record<NoticeTone, { background: string; border: string; text: string; icon: string; symbol: ReactNode }> = {
  info: { background: colors.surface, border: colors.line, text: colors.text, icon: colors.accent, symbol: <Info /> },
  good: { background: colors.goodSoft, border: colors.good, text: colors.good, icon: colors.good, symbol: <CircleCheck /> },
  warn: { background: colors.warnSoft, border: colors.warnLine, text: colors.warn, icon: colors.warn, symbol: <TriangleAlert /> },
  danger: { background: colors.dangerSoft, border: colors.dangerLine, text: colors.dangerText, icon: colors.dangerText, symbol: <TriangleAlert /> },
};

export interface NoticeProps {
  /** Uzun uyarıda kısa ad; `text` altında okunur renkte yazar. */
  title?: string;
  /** Ne oldu ve ne yapılacak, tek cümle. Boşsa yalnız `title` yazar. */
  text: string;
  tone?: NoticeTone;
  /** Verilmezse türün simgesi. */
  icon?: ReactNode;
  /** Sağdaki düğme; yer daralınca alta iner. */
  action?: ReactNode;
  /** Yazının altında: ilerleme, açılan ayrıntı. */
  children?: ReactNode;
  /** Kullanıcının az önceki işine yanıtsa: Android ekran okuyucusu belirdiği an okur (`role="alert"` orada tek başına okutmaz). */
  live?: "polite" | "assertive";
  /** ✕ ile kapanan şeridin yeri ölçülsün (`useHeldSpace`). */
  onLayout?: (e: LayoutChangeEvent) => void;
  testID?: string;
}

/** Ekrandaki uyarı / bilgi şeridi (tasarım s. 5). Uyarı ve hata, belirdiği an ekran okuyucuya duyurulur. */
export function Notice({ title, text, tone = "info", icon, action, children, live, onLayout, testID }: NoticeProps) {
  const s = useDesignStyles(createStyles);
  const c = TONES[tone];
  const urgent = tone === "warn" || tone === "danger";
  return (
    <View
      style={[s.notice, { backgroundColor: c.background, borderColor: c.border }]}
      accessibilityRole={urgent ? "alert" : undefined}
      accessibilityLiveRegion={live}
      onLayout={onLayout}
      testID={testID}
    >
      <View style={s.main}>
        {tintIcon(icon ?? c.symbol, c.icon, s.icon.width)}
        <View style={s.body}>
          {title ? <Text style={[s.title, { color: c.text }]}>{title}</Text> : null}
          {text ? <Text style={[s.text, { color: title ? colors.text : c.text }, title && tone === "info" ? s.quiet : null]}>{text}</Text> : null}
          {children}
        </View>
      </View>
      {urgent && isValidElement<ButtonProps>(action) && action.type === Button ? cloneElement(action, { edgeColor: c.icon }) : action}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    notice: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      alignContent: "center",
      gap: d.space.md,
      minHeight: d.control.main + d.space.md,
      paddingVertical: d.space.sm,
      paddingHorizontal: d.space.lg,
      borderWidth: 1,
      borderRadius: radius.panel,
    },
    main: { flex: 1, minWidth: 200, flexDirection: "row", alignItems: "center", gap: d.space.md },
    icon: { width: d.control.icon + 3 },
    body: { flex: 1, gap: 2 },
    title: { fontSize: d.type.body, fontWeight: "600" },
    text: { fontSize: d.type.body },
    // Bilgi şeridinde açıklama ikincil (tasarım s. 126); uyarı ve hatada tam okunur boyda kalır.
    quiet: { color: colors.textSecondary, fontSize: d.type.small },
  });
