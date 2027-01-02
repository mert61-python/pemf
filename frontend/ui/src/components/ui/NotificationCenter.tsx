// Author: mertaygn, cglrgrkn
/**
 * NotificationCenter — Python notification_panel.py'nin React karşılığı.
 * WebSocket üzerinden gelen bildirimleri listeler.
 */
import { StyleSheet, Text, View, Animated } from "react-native";
import { useRef, useEffect } from "react";
import { BellOff, CircleCheck, CircleX, Info, TriangleAlert, type LucideIcon } from "lucide-react-native";
import { useLiveData } from "@/context/LiveDataContext";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import type { AppNotification, NotificationLevel } from "@/types/domain";
import { ExpandableText } from "@/components/ui/ExpandableText";
import { groupNotifications } from "@/utils/notificationGroups";
import { withoutLeadingSymbol } from "@/utils/leadingSymbol";
import { isOpenError } from "@/utils/openError";
import { useTranslation } from "react-i18next";
import { etkinBicimYereli } from "@/i18n/lang";

const LEVELS: Record<NotificationLevel, { color: string; Icon: LucideIcon }> = {
  success: { color: colors.good, Icon: CircleCheck },
  warning: { color: colors.warn, Icon: TriangleAlert },
  error: { color: colors.dangerText, Icon: CircleX },
  info: { color: colors.textSecondary, Icon: Info },
};

const RESOLVED = { color: colors.textTertiary, Icon: CircleCheck };

interface Props {
  maxVisible?: number;
  compact?: boolean;
}

/** DA-42 (INC-A-53 DV-2): liste kısaltılırken okunmamış hata dışarıda kalmaz; sıra (en yeni üstte) değişmez. */
function gorunecekler(hepsi: AppNotification[], enFazla: number): AppNotification[] {
  const oncelikli = [...hepsi.filter(isOpenError), ...hepsi];
  const secilen = new Set([...new Set(oncelikli)].slice(0, enFazla));
  return hepsi.filter((n) => secilen.has(n));
}

/** Başlığı (`kabuk.bildirim.merkezBaslik`) ve düğmeleri (`NotificationActions`) çağıran çizer; kaydırma da onundur (iç içe kaydırıcı telefonda takılıyordu, S4 adım 3). */
export function NotificationCenter({ maxVisible = 20, compact = false }: Props) {
  const { t } = useTranslation();
  const { snapshot } = useLiveData();
  const s = useDesignStyles(createStyles);
  const notifications = gorunecekler(groupNotifications(snapshot.notifications), maxVisible);
  if (notifications.length === 0) {
    return (
      <View style={s.empty}>
        <BellOff size={s.icon.width} color={colors.textTertiary} />
        <Text style={s.emptyText}>{t("kabuk.bildirim.yok")}</Text>
      </View>
    );
  }
  return (
    <View>
      {notifications.map((n, idx) => (
        // `n.id` sunucu sayacıdır, sunucu yeniden başlayınca 1'e döner → saat ve sıra ile birlikte anahtar olur.
        <NotificationItem key={`${n.id ?? "n"}-${(n as { timestamp?: string }).timestamp ?? idx}`} notification={n} compact={compact} />
      ))}
      {compact ? null : <Text style={[s.emptyText, s.footnote]} testID="bildirim-butun-seanslar">{t("kabuk.bildirim.butunSeanslar")}</Text>}
    </View>
  );
}

function NotificationItem({ notification: n, compact }: { notification: AppNotification; compact: boolean }) {
  const { t, i18n } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { color, Icon } = n.cozuldu ? RESOLVED : LEVELS[n.level] ?? LEVELS.info;
  // I18N-P1: sunucu bildirimi iki dilli gelir (`mesajlar`); seçili dilin metni, yoksa (eski sunucu) Türkçe `message`.
  const metin = withoutLeadingSymbol(n.mesajlar?.[i18n.language === "en" ? "en" : "tr"] || n.message);
  const fadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 300,
      useNativeDriver: true,
    }).start();
    return () => fadeAnim.stopAnimation(); // DÜŞÜK fix: unmount'ta animasyonu durdur (sızıntı önle)
  }, [fadeAnim]);

  return (
    <Animated.View style={[s.item, { opacity: fadeAnim }]}>
      <View style={s.icon}><Icon size={s.icon.width} color={color} /></View>
      <View style={s.itemBody}>
        {/* ⚠️ SAHİP BİLDİRİMİ (2026-09-12): "bildirim sığmayınca üç noktadan sonrasını
            kullanıcı hiçbir şekilde okuyamıyor, bildirimin üzerine tıklayınca tamamının
            açılması lazım aslında."
            Bildirim metinleri EYLEM söyler (ör. "…Kartı güncel firmware ile yeniden
            programlayın (CubeIDE: Project → Clean → Build → Run)"). Tam da o eylem cümlesi
            üç noktanın ARKASINDA kalıyordu — yani uyarı, ne yapılacağını söyleyemiyordu. */}
        <ExpandableText
          // INC-A-11: sıkışık kipte (Ana Ekran) de iki satır — tek satır uzun bildirimi baştan kesiyordu (tamamı yine dokununca açılır).
          satir={compact ? 2 : 3}
          style={n.cozuldu ? s.resolved : s.message}
          kapStili={s.messageBox}
          testID="bildirim-metni"
        >
          {n.cozuldu ? `${t("kabuk.bildirim.cozuldu")} · ${metin}` : metin}
        </ExpandableText>
      </View>
      {compact ? null : <Text style={s.time}>{formatTime(n.timestamp)}</Text>}
    </Animated.View>
  );
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    // Y295: biçim etkin dilde (en-GB de 24 saat — "2:05 PM" değil).
    return d.toLocaleTimeString(etkinBicimYereli(), { hour: "2-digit", minute: "2-digit" });
  } catch {
    /* istanbul ignore next -- SAVUNMA: toLocaleTimeString geçerli seçeneklerle fırlatmaz */
    return iso;
  }
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    item: { flexDirection: "row", alignItems: "flex-start", gap: d.space.md, paddingVertical: d.space.xs, paddingHorizontal: d.space.lg, borderTopWidth: 1, borderTopColor: colors.line },
    icon: { width: d.control.icon, minHeight: d.control.min, justifyContent: "center" },
    itemBody: { flex: 1 },
    // INC-A-11 → INC-A-18: genişlet / daralt düğmesinin KABI en az dokunma hedefi — satır sınırlı metne minHeight verilmez
    // (web'de line-clamp + minHeight kırpılan 3. satırın üstünü gösterebiliyordu).
    message: { color: colors.text, fontSize: d.type.body },
    resolved: { color: colors.textSecondary, fontSize: d.type.body },
    messageBox: { minHeight: d.control.min, justifyContent: "center" },
    time: { color: colors.textTertiary, fontSize: d.type.small, lineHeight: d.control.min, fontVariant: ["tabular-nums"] },
    empty: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: d.space.sm, paddingVertical: d.space.xl, paddingHorizontal: d.space.lg },
    emptyText: { color: colors.textSecondary, fontSize: d.type.body },
    // Bildirim satırlarının payı: liste altındaki açıklama pencerenin kenarına yapışmaz.
    footnote: { paddingHorizontal: d.space.lg, paddingVertical: d.space.md },
  });
