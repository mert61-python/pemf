// Author: mertaygn, cglrgrkn
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { ChevronDown, ChevronUp } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { CloseButton } from "@/components/ui/CloseButton";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import type { Design } from "@/theme/design";
import { longestWordWidth } from "@/theme/fonts";
import { colors, radius } from "@/theme/tokens";

export interface LaunchNoticeProps {
  icon: ReactNode;
  title: string;
  /** Tek cümle açıklama; telefonda yer kaplamasın diye ancak bölüm açılınca yazar. */
  text?: string;
  /** Sağdaki asıl düğme (`Button`, secondary · sm). */
  action?: ReactNode;
  /** "Sonra": geniş ekranda yazılı düğme, telefonda X. `hint` ekran okuyucuya ne olacağını söyler. */
  dismiss?: { label: string; hint?: string; onPress: () => void; disabled?: boolean; testID?: string };
  /** Verilirse satırın kendisi alttaki bölümü açıp kapatır. */
  onToggle?: () => void;
  /** Satırın altında açılan bölüm. */
  children?: ReactNode;
  testID?: string;
}

/** İlk açılıştaki tek satırlık iş (tasarım s. 10, 79, 113, 146): yedek anahtarı, ad ve kurum, tanıtım. `LaunchNoticeRow` içinde durur. */
export function LaunchNotice({ icon, title, text, action, dismiss, onToggle, children, testID }: LaunchNoticeProps) {
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  const { fontScale } = useWindowDimensions();
  const { contentWidth } = useResponsive();
  // Simge(ler) ve en uzun sözcük bu kadar yer ister; yoksa düğmeler alt satıra iner (sözcük ortadan bölünmez).
  const icons = d.control.icon + 3 + d.space.md + (onToggle ? d.control.icon + d.space.md : 0);
  const wordsWidth = { minWidth: Math.min(icons + longestWordWidth(title, d.type.body, fontScale), contentWidth - 2 * d.space.lg) };
  const open = !!children;
  const Chevron = open ? ChevronUp : ChevronDown;
  const body = (
    <>
      {tintIcon(icon, colors.accent, d.control.icon + 3)}
      <View style={s.body}>
        <Text style={s.title}>{title}</Text>
        {text && !d.phone ? <Text style={s.text}>{text}</Text> : null}
      </View>
      {onToggle ? <Chevron color={colors.textTertiary} size={d.control.icon} /> : null}
    </>
  );
  return (
    <View style={[s.notice, open && s.noticeOpen]} testID={testID}>
      <View style={s.line}>
        {onToggle ? (
          <Pressable style={[s.main, wordsWidth]} onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }}>
            {body}
          </Pressable>
        ) : (
          <View style={[s.main, wordsWidth]}>{body}</View>
        )}
        <View style={s.actions}>
          {dismiss && !d.phone ? (
            <Button label={dismiss.label} accessibilityLabel={dismiss.hint ?? dismiss.label} variant="ghost" size="sm" onPress={dismiss.onPress}
              disabled={dismiss.disabled} testID={dismiss.testID} />
          ) : null}
          {action}
          {dismiss && d.phone ? (
            <CloseButton label={dismiss.hint ?? dismiss.label} onPress={dismiss.onPress} disabled={dismiss.disabled} testID={dismiss.testID} />
          ) : null}
        </View>
      </View>
      {open ? (
        <View style={s.open}>
          {text && d.phone ? <Text style={s.text}>{text}</Text> : null}
          {children}
        </View>
      ) : null}
    </View>
  );
}

/** İlk açılış satırları yan yana (yer yoksa alt alta). Hiç satır yoksa yer tutmaz: alt boşluğu satırlar taşır, kabın payı geri alınır. */
export function LaunchNoticeRow({ children }: { children: ReactNode }) {
  const s = useDesignStyles(createStyles);
  return <View style={s.row}>{children}</View>;
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    row: { flexDirection: "row", flexWrap: "wrap", alignItems: "stretch", columnGap: d.space.md, marginBottom: -d.layout.gap },
    notice: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: d.phone ? "100%" : 400,
      minWidth: 0,
      justifyContent: "center",
      marginBottom: d.phone ? d.space.sm : d.layout.gap,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radius.panel,
    },
    noticeOpen: { flexBasis: "100%" },
    line: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", alignItems: "center", gap: d.space.sm, paddingVertical: d.space.xs, paddingLeft: d.space.md, paddingRight: d.space.sm },
    main: { flex: 1, flexDirection: "row", alignItems: "center", gap: d.space.md, minHeight: d.control.min },
    // Yer yoksa düğmeler birlikte alta iner.
    actions: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    body: { flex: 1, gap: 2 },
    title: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    text: { color: colors.textSecondary, fontSize: d.type.small },
    open: { gap: d.space.md, paddingHorizontal: d.space.md, paddingTop: d.space.xs, paddingBottom: d.space.md },
  });
